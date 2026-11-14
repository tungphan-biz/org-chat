package whatsmeow

import (
	"errors"
	"fmt"
	"testing"

	"go.mau.fi/libsignal/signalerror"
)

func TestRetryTraceTokenIsStableAndDoesNotExposeMessageID(t *testing.T) {
  first := retryTraceToken("private-message-id-1")
  if len(first) != 12 { t.Fatalf("expected 12-hex token, got %q", first) }
  if first != retryTraceToken("private-message-id-1") { t.Fatal("same message should correlate across stages") }
  if first == retryTraceToken("private-message-id-2") { t.Fatal("different messages must not share trace tokens") }
  if first == "private-message-id-1" || retryTraceToken("") != "missing" { t.Fatal("raw IDs may never be logged") }
}

func TestRetryNeedsIdentityForMissingSignalSession(t *testing.T) {
	tests := []struct {
		name        string
		err         error
		unavailable bool
		want        bool
	}{
		{name: "no session", err: signalerror.ErrNoSessionForUser, want: true},
		{name: "wrapped no session", err: fmt.Errorf("normal message: %w", signalerror.ErrNoSessionForUser), want: true},
		{name: "invalid existing ratchet", err: signalerror.ErrNoValidSessions, want: true},
		{name: "wrapped invalid ratchet", err: fmt.Errorf("normal message: %w", signalerror.ErrNoValidSessions), want: true},
		{name: "uninitialized session", err: signalerror.ErrUninitializedSession, want: true},
		{name: "unavailable sender key", unavailable: true, want: true},
		{name: "other decrypt failure", err: errors.New("bad ciphertext"), want: false},
		{name: "successful decryption", want: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := retryNeedsIdentity(tt.err, tt.unavailable); got != tt.want {
				t.Errorf("retryNeedsIdentity() = %v, want %v", got, tt.want)
			}
		})
	}
}
