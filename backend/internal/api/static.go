package api

import (
	"net/http"
	"path"
	"path/filepath"
	"strings"

	"github.com/gin-gonic/gin"
)

// registerStatic 把未匹配的请求交给前端构建产物（frontend/dist），
// 找不到对应文件时回退 index.html，供 Vue Router 在浏览器端解析。
//
// 只在 APP_STATIC_DIR 非空时启用；后端单独运行时行为不变。
func registerStatic(router *gin.Engine, dir string, originHandler gin.HandlerFunc) {
	fs := http.Dir(dir)
	files := http.FileServer(fs)
	index := filepath.Join(dir, "index.html")

	router.NoRoute(func(c *gin.Context) {
		req := c.Request
		p := req.URL.Path

		// /api 下未注册的路径是真 404，不能回退成 index.html，
		// 否则接口路径写错时前端会拿到一页 HTML，排查方向就偏了。
		if p == "/api" || strings.HasPrefix(p, "/api/") {
			fail(c, http.StatusNotFound, "not_found")
			return
		}

		if req.Method == http.MethodOptions {
			originHandler(c)
			return
		}

		if req.Method != http.MethodGet && req.Method != http.MethodHead {
			c.Header("Allow", "GET, HEAD")
			c.Status(http.StatusMethodNotAllowed)
			return
		}

		// Vite 的 /assets/ 文件名带内容哈希，可以放心长期缓存。
		if strings.HasPrefix(p, "/assets/") {
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
		}

		name := path.Clean(p)
		if name == "/" {
			name = "/index.html"
		}
		// index.html 引用的是带哈希的资源，本身不能长缓存，否则发版后拿不到新入口。
		if name == "/index.html" {
			c.Header("Cache-Control", "no-cache")
		}
		// 只有确实存在的普通文件才交给 FileServer；目录和不存在的路径回退入口页。
		if f, err := fs.Open(name); err == nil {
			info, statErr := f.Stat()
			f.Close()
			if statErr == nil && !info.IsDir() {
				files.ServeHTTP(c.Writer, req)
				return
			}
		}

		c.Header("Cache-Control", "no-cache")
		c.File(index)
	})
}
