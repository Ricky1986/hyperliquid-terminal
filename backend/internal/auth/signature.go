package auth

import (
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"
	"golang.org/x/crypto/sha3"
)

func NormalizeAddress(value string) (string, bool) {
	if len(value) != 42 || !strings.EqualFold(value[:2], "0x") {
		return "", false
	}
	_, err := hex.DecodeString(value[2:])
	return strings.ToLower(value), err == nil
}

func personalHash(message string) []byte {
	hash := sha3.NewLegacyKeccak256()
	_, _ = fmt.Fprintf(hash, "\x19Ethereum Signed Message:\n%d%s", len(message), message)
	return hash.Sum(nil)
}

func verify(message, signature, address string) bool {
	if len(signature) != 132 || !strings.HasPrefix(signature, "0x") {
		return false
	}
	bytes, err := hex.DecodeString(signature[2:])
	if err != nil {
		return false
	}
	recovery := bytes[64]
	if recovery < 2 {
		recovery += 27
	}
	if recovery != 27 && recovery != 28 {
		return false
	}
	compact := append([]byte{recovery}, bytes[:64]...)
	key, _, err := ecdsa.RecoverCompact(compact, personalHash(message))
	if err != nil {
		return false
	}
	hash := sha3.NewLegacyKeccak256()
	_, _ = hash.Write(key.SerializeUncompressed()[1:])
	return "0x"+hex.EncodeToString(hash.Sum(nil)[12:]) == address
}
