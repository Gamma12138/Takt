package server

import (
	"embed"
	"io/fs"
)

//go:embed all:web
var embeddedWeb embed.FS

// WebFS returns the embedded static frontend rooted at server/web.
func WebFS() (fs.FS, error) {
	return fs.Sub(embeddedWeb, "web")
}
