package server

import (
	"errors"
	"fmt"
	"testing"
)

func sampleEnvelope(cipherText string) VaultEnvelope {
	return VaultEnvelope{
		Format:     "takt-vault",
		Version:    2,
		Rev:        1,
		KDF:        "PBKDF2-SHA256",
		Iterations: 600_000,
		Cipher:     "AES-256-GCM",
		Salt:       "c2FsdDEyMzQ1Njc4OTA=",
		IV:         "aXYxMjM0NTY3ODkw",
		Ciphertext: cipherText,
	}
}

func TestFileStoreLifecycleAndRollingBackups(t *testing.T) {
	dir := t.TempDir()
	store, err := NewFileStore(dir, 3)
	if err != nil {
		t.Fatalf("NewFileStore: %v", err)
	}

	hasVault, ver, err := store.Health()
	if err != nil || hasVault || ver != 0 {
		t.Fatalf("expected empty health, got hasVault=%v ver=%d err=%v", hasVault, ver, err)
	}

	if _, err := store.Get(); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound, got %v", err)
	}

	// Write versions 1..5 to test rolling backup cap (3 snapshots)
	for i := range 5 {
		env := sampleEnvelope(fmt.Sprintf("cipher-%d", i+1))
		env.Rev = int64(i + 1)
		rec, err := store.Put(int64(i), env)
		if err != nil {
			t.Fatalf("Put v%d: %v", i+1, err)
		}
		if rec.Version != int64(i+1) {
			t.Fatalf("expected version %d, got %d", i+1, rec.Version)
		}
	}

	// Stale expectedVersion triggers conflict and returns latest record
	latest, err := store.Put(2, sampleEnvelope("stale"))
	if !errors.Is(err, ErrVersionConflict) {
		t.Fatalf("expected ErrVersionConflict, got %v", err)
	}
	if latest.Version != 5 || latest.Envelope.Ciphertext != "cipher-5" {
		t.Fatalf("unexpected latest record on conflict: %+v", latest)
	}

	// Rolling snapshots capped at 3
	snaps, err := store.ListSnapshots()
	if err != nil {
		t.Fatalf("ListSnapshots: %v", err)
	}
	if len(snaps) != 3 {
		t.Fatalf("expected 3 rolling snapshots, got %d", len(snaps))
	}

	// Reload from disk in fresh store instance
	reloaded, err := NewFileStore(dir, 3)
	if err != nil {
		t.Fatalf("reload NewFileStore: %v", err)
	}
	rec, err := reloaded.Get()
	if err != nil {
		t.Fatalf("reloaded Get: %v", err)
	}
	if rec.Version != 5 || rec.Envelope.Ciphertext != "cipher-5" {
		t.Fatalf("reloaded mismatch: %+v", rec)
	}

	// Delete removes vault and all rolling snapshots
	if err := reloaded.Delete(); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if _, err := reloaded.Get(); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound after Delete, got %v", err)
	}
	snapsAfter, err := reloaded.ListSnapshots()
	if err != nil || len(snapsAfter) != 0 {
		t.Fatalf("expected 0 snapshots after Delete, got %d err=%v", len(snapsAfter), err)
	}
}

func TestFileStoreRejectsInvalidEnvelopes(t *testing.T) {
	store, err := NewFileStore(t.TempDir(), 2)
	if err != nil {
		t.Fatalf("NewFileStore: %v", err)
	}

	bad := sampleEnvelope("abc")
	bad.Cipher = "PLAINTEXT"
	if _, err := store.Put(0, bad); !errors.Is(err, ErrInvalidEnvelope) {
		t.Fatalf("expected ErrInvalidEnvelope, got %v", err)
	}

	oldVer := sampleEnvelope("abc")
	oldVer.Version = 1
	if _, err := store.Put(0, oldVer); !errors.Is(err, ErrInvalidEnvelope) {
		t.Fatalf("expected ErrInvalidEnvelope for v1 envelope, got %v", err)
	}

	zeroRev := sampleEnvelope("abc")
	zeroRev.Rev = 0
	if _, err := store.Put(0, zeroRev); !errors.Is(err, ErrInvalidEnvelope) {
		t.Fatalf("expected ErrInvalidEnvelope for zero rev, got %v", err)
	}

	lowIter := sampleEnvelope("abc")
	lowIter.Iterations = 10_000
	if _, err := store.Put(0, lowIter); !errors.Is(err, ErrInvalidEnvelope) {
		t.Fatalf("expected ErrInvalidEnvelope for low iterations, got %v", err)
	}

	highIter := sampleEnvelope("abc")
	highIter.Iterations = 10_000_000
	if _, err := store.Put(0, highIter); !errors.Is(err, ErrInvalidEnvelope) {
		t.Fatalf("expected ErrInvalidEnvelope for excessive iterations, got %v", err)
	}
}
