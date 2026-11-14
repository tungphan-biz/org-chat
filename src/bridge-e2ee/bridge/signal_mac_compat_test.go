package bridge

import (
    "crypto/hmac"
    "crypto/sha256"
    "testing"

    "go.mau.fi/libsignal/protocol"
    "go.mau.fi/libsignal/serialize"
    "go.mau.fi/libsignal/util/keyhelper"
    "google.golang.org/protobuf/encoding/protowire"
    "google.golang.org/protobuf/proto"
)

// Messenger ciphertexts may contain protobuf extensions unknown to this
// client. MAC verification must cover the bytes actually received, not a
// reconstructed protobuf that discards those extensions.
func TestMessengerSignalMessageVerifiesWireMACWithUnknownField(t *testing.T) {
    remote, err := keyhelper.GenerateIdentityKeyPair()
    if err != nil { t.Fatal(err) }
    local, err := keyhelper.GenerateIdentityKeyPair()
    if err != nil { t.Fatal(err) }
    count := uint32(0)
    raw, err := proto.Marshal(&serialize.SignalMessage{
        RatchetKey: remote.PublicKey().PublicKey().Serialize(),
        Counter: &count,
        PreviousCounter: &count,
        Ciphertext: make([]byte, 32),
    })
    if err != nil { t.Fatal(err) }

    // Simulate a valid additional extension in a received Signal protobuf.
    raw = protowire.AppendTag(raw, 9, protowire.BytesType)
    raw = protowire.AppendBytes(raw, []byte{0x55, 0x31, 0x10})
    signedBody := append([]byte{0x33}, raw...)
    macKey := make([]byte, 32)
    mac := hmac.New(sha256.New, macKey)
    mac.Write(remote.PublicKey().PublicKey().Serialize())
    mac.Write(local.PublicKey().PublicKey().Serialize())
    mac.Write(signedBody)
    wire := append(signedBody, mac.Sum(nil)[:protocol.MacLength]...)

    parsed, err := protocol.NewSignalMessageFromBytes(wire, &serialize.ProtoBufSignalMessageSerializer{})
    if err != nil { t.Fatal(err) }
    if err := parsed.VerifyMac(3, remote.PublicKey(), local.PublicKey(), macKey); err != nil {
        t.Fatalf("valid received Messenger Signal MAC rejected after protobuf reserialization: %v", err)
    }

    // An actual modified MAC must still be rejected.
    wire[len(wire)-1] ^= 0x40
    tampered, err := protocol.NewSignalMessageFromBytes(wire, &serialize.ProtoBufSignalMessageSerializer{})
    if err != nil { t.Fatal(err) }
    if err := tampered.VerifyMac(3, remote.PublicKey(), local.PublicKey(), macKey); err == nil {
        t.Fatal("tampered Signal MAC unexpectedly accepted")
    }
}
