// Package web embeds the built React UI.
package web

import "embed"

// Dist holds the compiled UI (web/dist).
//
//go:embed all:dist
var Dist embed.FS
