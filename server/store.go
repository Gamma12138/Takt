package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	MinPBKDF2Iterations = 100_000
	MaxPBKDF2Iterations = 2_000_000
)

var (
	ErrNotFound        = errors.New("vault not found")
	ErrVersionConflict = errors.New("vault version conflict")
	ErrInvalidEnvelope = errors.New("invalid encrypted vault envelope")
)

// VaultEnvelope matches the frontend v2 AES-256-GCM encrypted payload with AAD & rev.
// The server never decrypts or inspects plaintext secrets.
type VaultEnvelope struct {
	Format     string `json:"format"`
	Version    int    `json:"version"`
	Rev        int64  `json:"rev"`
	KDF        string `json:"kdf"`
	Iterations int    `json:"iterations"`
	Cipher     string `json:"cipher"`
	Salt       string `json:"salt"`
	IV         string `json:"iv"`
	Ciphertext string `json:"ciphertext"`
}

func (e VaultEnvelope) Validate() error {
	if e.Format != "takt-vault" || e.Version != 2 {
		return fmt.Errorf("%w: unsupported format or version", ErrInvalidEnvelope)
	}
	if e.Rev < 1 {
		return fmt.Errorf("%w: invalid revision", ErrInvalidEnvelope)
	}
	if e.KDF != "PBKDF2-SHA256" || e.Cipher != "AES-256-GCM" {
		return fmt.Errorf("%w: unsupported kdf or cipher", ErrInvalidEnvelope)
	}
	if e.Iterations < MinPBKDF2Iterations || e.Iterations > MaxPBKDF2Iterations {
		return fmt.Errorf(
			"%w: kdf iterations out of bounds (%d..%d)",
			ErrInvalidEnvelope,
			MinPBKDF2Iterations,
			MaxPBKDF2Iterations,
		)
	}
	if e.Salt == "" || e.IV == "" || e.Ciphertext == "" {
		return fmt.Errorf("%w: missing cryptographic fields", ErrInvalidEnvelope)
	}
	return nil
}

// StoredRecord wraps the encrypted envelope with optimistic-locking metadata.
type StoredRecord struct {
	Version   int64         `json:"version"`
	UpdatedAt time.Time     `json:"updatedAt,omitzero"`
	Envelope  VaultEnvelope `json:"envelope"`
}

// SnapshotInfo describes one rolling backup file on disk.
type SnapshotInfo struct {
	Index     int       `json:"index"`
	Size      int64     `json:"size"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// FileStore persists a single encrypted vault file using mutex-guarded
// optimistic locking, fsynced atomic rename, and rolling backup snapshots.
type FileStore struct {
	mu         sync.Mutex
	dir        string
	vaultPath  string
	maxBackups int
}

func NewFileStore(dataDir string, maxBackups int) (*FileStore, error) {
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return nil, fmt.Errorf("create data dir %q: %w", dataDir, err)
	}
	if err := probeWritableDir(dataDir); err != nil {
		return nil, fmt.Errorf(
			"data dir %q is not writable by uid %d (hint: chown -R %d:%d ./data): %w",
			dataDir,
			os.Getuid(),
			os.Getuid(),
			os.Getgid(),
			err,
		)
	}
	if maxBackups < 0 {
		maxBackups = 0
	}
	return &FileStore{
		dir:        dataDir,
		vaultPath:  filepath.Join(dataDir, "vault.json"),
		maxBackups: maxBackups,
	}, nil
}

func probeWritableDir(dir string) error {
	f, err := os.CreateTemp(dir, ".takt-write-probe.*")
	if err != nil {
		return err
	}
	name := f.Name()
	closeErr := f.Close()
	removeErr := os.Remove(name)
	if closeErr != nil {
		return closeErr
	}
	return removeErr
}

// Health returns whether a vault exists on disk and its current version.
func (s *FileStore) Health() (hasVault bool, version int64, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	rec, err := s.readLocked()
	if errors.Is(err, ErrNotFound) {
		return false, 0, nil
	}
	if err != nil {
		return false, 0, err
	}
	return true, rec.Version, nil
}

// Get reads the current encrypted vault record.
func (s *FileStore) Get() (StoredRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readLocked()
}

// Put writes a new encrypted vault record if expectedVersion matches current.
// On conflict it returns the latest StoredRecord alongside ErrVersionConflict.
func (s *FileStore) Put(expectedVersion int64, env VaultEnvelope) (StoredRecord, error) {
	if err := env.Validate(); err != nil {
		return StoredRecord{}, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	var currentVersion int64
	currentRec, err := s.readLocked()
	if err != nil && !errors.Is(err, ErrNotFound) {
		return StoredRecord{}, err
	}
	if err == nil {
		currentVersion = currentRec.Version
	}

	if expectedVersion != currentVersion {
		return currentRec, ErrVersionConflict
	}

	next := StoredRecord{
		Version:   currentVersion + 1,
		UpdatedAt: time.Now().UTC(),
		Envelope:  env,
	}
	encoded, err := json.MarshalIndent(next, "", "  ")
	if err != nil {
		return StoredRecord{}, fmt.Errorf("marshal vault: %w", err)
	}
	encoded = append(encoded, '\n')

	if currentVersion > 0 && s.maxBackups > 0 {
		if err := s.rotateBackupsLocked(); err != nil {
			return StoredRecord{}, fmt.Errorf("rotate backups: %w", err)
		}
	}

	if err := s.writeAtomicLocked(encoded); err != nil {
		return StoredRecord{}, err
	}
	return next, nil
}

// Delete removes the current vault file and all rolling backup snapshots.
func (s *FileStore) Delete() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := os.Remove(s.vaultPath); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove vault: %w", err)
	}
	for i := 1; i <= s.maxBackups; i++ {
		if err := os.Remove(s.backupPath(i)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("remove snapshot %d: %w", i, err)
		}
	}
	if dirFile, err := os.Open(s.dir); err == nil {
		_ = dirFile.Sync()
		_ = dirFile.Close()
	}
	return nil
}

// ListSnapshots returns metadata for existing rolling backup files (.1..maxBackups).
func (s *FileStore) ListSnapshots() ([]SnapshotInfo, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	snapshots := make([]SnapshotInfo, 0, s.maxBackups)
	for i := 1; i <= s.maxBackups; i++ {
		info, err := os.Stat(s.backupPath(i))
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		snapshots = append(snapshots, SnapshotInfo{
			Index:     i,
			Size:      info.Size(),
			UpdatedAt: info.ModTime().UTC(),
		})
	}
	return snapshots, nil
}

func (s *FileStore) backupPath(index int) string {
	return fmt.Sprintf("%s.%d", s.vaultPath, index)
}

func (s *FileStore) readLocked() (StoredRecord, error) {
	raw, err := os.ReadFile(s.vaultPath)
	if errors.Is(err, fs.ErrNotExist) {
		return StoredRecord{}, ErrNotFound
	}
	if err != nil {
		return StoredRecord{}, fmt.Errorf("read vault: %w", err)
	}
	var rec StoredRecord
	if err := json.Unmarshal(raw, &rec); err != nil {
		return StoredRecord{}, fmt.Errorf("decode vault: %w", err)
	}
	return rec, nil
}

func (s *FileStore) rotateBackupsLocked() error {
	for i := s.maxBackups; i >= 2; i-- {
		src := s.backupPath(i - 1)
		dst := s.backupPath(i)
		if _, err := os.Stat(src); errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err := os.Rename(src, dst); err != nil {
			return err
		}
	}
	raw, err := os.ReadFile(s.vaultPath)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return os.WriteFile(s.backupPath(1), raw, 0o600)
}

func (s *FileStore) writeAtomicLocked(data []byte) error {
	tmp, err := os.CreateTemp(s.dir, "vault.json.tmp.*")
	if err != nil {
		return fmt.Errorf("create temp vault: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("chmod temp vault: %w", err)
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write temp vault: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("fsync temp vault: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp vault: %w", err)
	}
	if err := os.Rename(tmpName, s.vaultPath); err != nil {
		return fmt.Errorf("rename vault: %w", err)
	}
	cleanup = false

	// Best-effort directory fsync for crash durability.
	if dirFile, err := os.Open(s.dir); err == nil {
		_ = dirFile.Sync()
		_ = dirFile.Close()
	}
	return nil
}
