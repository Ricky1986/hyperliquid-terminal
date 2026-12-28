package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"github.com/go-sql-driver/mysql"
	"gorm.io/gorm"
)

const ChallengeTTL = 5 * time.Minute
const SessionTTL = 12 * time.Hour

var ErrInvalidProof = errors.New("invalid or expired wallet proof")
var ErrWalletInUse = errors.New("wallet already assigned")

type Service struct {
	DB      *gorm.DB
	Origin  string
	Network string
}

type challenge struct {
	ID        string    `json:"id" gorm:"primaryKey"`
	Address   string    `json:"-"`
	Message   string    `json:"message"`
	Purpose   string    `json:"-"`
	UserID    uint64    `json:"-"`
	ExpiresAt time.Time `json:"expiresAt"`
}

type User struct {
	ID   uint64 `json:"id"`
	Name string `json:"name"`
}

type Wallet struct {
	Address string `json:"address" gorm:"primaryKey"`
	UserID  uint64 `json:"-"`
}

type session struct {
	TokenHash string `gorm:"primaryKey"`
	UserID    uint64
	ExpiresAt time.Time
}

func randomToken() (string, error) {
	var token [32]byte
	if _, err := rand.Read(token[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(token[:]), nil
}

func (s Service) Issue(ctx context.Context, address, purpose string, userID uint64) (challenge, error) {
	id, err := randomToken()
	if err != nil {
		return challenge{}, err
	}
	expiry := time.Now().UTC().Add(ChallengeTTL)
	message := fmt.Sprintf("Hyperliquid Terminal wallet verification\n\nOrigin: %s\nNetwork: %s\nAddress: %s\nPurpose: %s\nNonce: %s\nExpires: %s",
		s.Origin, s.Network, address, purpose, id, expiry.Format(time.RFC3339))
	c := challenge{ID: id, Address: address, Message: message, Purpose: purpose, UserID: userID, ExpiresAt: expiry}
	return c, s.DB.WithContext(ctx).Create(&c).Error
}

func (s Service) Verify(ctx context.Context, id, signature, purpose string, userID uint64) (string, error) {
	token, err := randomToken()
	if err != nil {
		return "", err
	}
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		now := time.Now().UTC()
		var proof challenge
		result := tx.Where("id = ? AND purpose = ? AND user_id = ? AND expires_at > ?", id, purpose, userID, now).Take(&proof)
		if errors.Is(result.Error, gorm.ErrRecordNotFound) {
			return ErrInvalidProof
		}
		if result.Error != nil {
			return result.Error
		}
		expected := fmt.Sprintf("Hyperliquid Terminal wallet verification\n\nOrigin: %s\nNetwork: %s\n", s.Origin, s.Network)
		if len(proof.Message) < len(expected) || proof.Message[:len(expected)] != expected || !verify(proof.Message, signature, proof.Address) {
			return ErrInvalidProof
		}
		consumed := tx.Where("id = ? AND expires_at > ?", id, now).Delete(&challenge{})
		if consumed.Error != nil {
			return consumed.Error
		}
		if consumed.RowsAffected != 1 {
			return ErrInvalidProof
		}

		var wallet Wallet
		found := tx.Where("address = ?", proof.Address).Take(&wallet).Error
		if found != nil && !errors.Is(found, gorm.ErrRecordNotFound) {
			return found
		}
		if purpose == "bind" && found == nil {
			if wallet.UserID == userID {
				return nil
			}
			return ErrWalletInUse
		}
		if errors.Is(found, gorm.ErrRecordNotFound) {
			if purpose == "login" {
				var user User
				if err := tx.Create(&user).Error; err != nil {
					return err
				}
				userID = user.ID
			}
			wallet = Wallet{Address: proof.Address, UserID: userID}
			if err := tx.Create(&wallet).Error; err != nil {
				var dbError *mysql.MySQLError
				if errors.As(err, &dbError) && dbError.Number == 1062 {
					return ErrWalletInUse
				}
				return err
			}
		}
		if purpose == "bind" {
			return nil
		}
		return tx.Create(&session{TokenHash: s.tokenHash(token), UserID: wallet.UserID, ExpiresAt: now.Add(SessionTTL)}).Error
	})
	return token, err
}

func (s Service) tokenHash(token string) string {
	sum := sha256.Sum256([]byte(s.Origin + "\n" + s.Network + "\n" + token))
	return hex.EncodeToString(sum[:])
}

func (s Service) Lookup(ctx context.Context, token string) (uint64, error) {
	var found session
	err := s.DB.WithContext(ctx).
		Where("token_hash = ? AND expires_at > ?", s.tokenHash(token), time.Now().UTC()).
		Take(&found).Error
	return found.UserID, err
}

func (s Service) Revoke(ctx context.Context, token string) error {
	return s.DB.WithContext(ctx).Where("token_hash = ?", s.tokenHash(token)).Delete(&session{}).Error
}

func (s Service) Profile(ctx context.Context, id uint64) (User, []Wallet, error) {
	db := s.DB.WithContext(ctx)
	var user User
	wallets := make([]Wallet, 0)
	if err := db.Take(&user, id).Error; err != nil {
		return user, wallets, err
	}
	err := db.Where("user_id = ?", id).Order("address").Find(&wallets).Error
	return user, wallets, err
}

func (s Service) Rename(ctx context.Context, id uint64, name string) error {
	return s.DB.WithContext(ctx).Model(&User{}).Where("id = ?", id).Update("name", name).Error
}
