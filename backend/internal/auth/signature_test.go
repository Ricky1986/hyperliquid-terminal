package auth

import (
	"encoding/hex"
	"testing"

	"github.com/decred/dcrd/dcrec/secp256k1/v4"
	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"
)

func TestWalletProof(t *testing.T) {
	key := secp256k1.PrivKeyFromBytes([]byte{1})
	const address = "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf"
	const message = "Hyperliquid Terminal\n钱包登录"
	compact := ecdsa.SignCompact(key, personalHash(message), false)
	signature := "0x" + hex.EncodeToString(append(compact[1:], compact[0]))
	if !verify(message, signature, address) {
		t.Fatal("valid signature rejected")
	}
	if verify(message+"!", signature, address) || verify(message, signature, "0x") {
		t.Fatal("signature accepted for mismatched proof")
	}
	if verify(message, "0x1234", address) {
		t.Fatal("invalid signature accepted")
	}
}
