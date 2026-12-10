// pico.v v0.0.4 (TechEmpower's pico.v entry) carried over to C line by line, on the
// same C picoev and the same picohttpparser fork. The original is old V syntax that
// today's V no longer compiles, and V turned it into this C anyway.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

#include "picoev/src/picoev.h"
#include "picohttpparser/picohttpparser.h"

#define MAX_FDS 1024
#define TIMEOUT_SECS 8
#define MAX_TIMEOUT 10
#define MAX_READ 4096
#define MAX_WRITE 8192

static const char *volatile date;
static char *bufs, *outs;
static int idx[MAX_FDS], oidx[MAX_FDS];

static inline char *cpy(char *dst, const char *s, int n) { memcpy(dst, s, n); return dst + n; }
#define CPY(dst, lit) (dst = cpy(dst, lit, sizeof(lit) - 1))

// main.v's callback with the Response methods inlined.
static inline char *callback(const char *method, const char *path, char *r) {
	if (memcmp(method, "GET ", 4) == 0) {
		if (memcmp(path, "/plaintext", 10) == 0) {
			CPY(r, "HTTP/1.1 200 OK\r\n");
			CPY(r, "Server: V\r\n");
			CPY(r, "Date: "); r = cpy(r, date, 29); CPY(r, "\r\n");
			CPY(r, "Content-Type: text/plain\r\n");
			CPY(r, "Content-Length: "); r += u64toa(r, 13); CPY(r, "\r\n\r\n");
			CPY(r, "Hello, World!");
		} else if (memcmp(path, "/json", 5) == 0) {
			char body[64];
			int n = snprintf(body, sizeof body, "{\"message\":\"%s\"}", "Hello, World!");
			CPY(r, "HTTP/1.1 200 OK\r\n");
			CPY(r, "Server: V\r\n");
			CPY(r, "Date: "); r = cpy(r, date, 29); CPY(r, "\r\n");
			CPY(r, "Content-Type: application/json\r\n");
			CPY(r, "Content-Length: "); r += u64toa(r, n); CPY(r, "\r\n\r\n");
			r = cpy(r, body, n);
		} else {
			CPY(r, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
		}
	} else {
		CPY(r, "HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\n\r\n");
	}
	return r;
}

static void setup_sock(int fd) {
	int on = 1;
	if (setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &on, sizeof(int)) < 0) puts("setup_sock.setup_sock failed");
	if (fcntl(fd, F_SETFL, O_NONBLOCK) != 0) puts("fcntl failed");
}

static void close_conn(picoev_loop *loop, int fd) {
	picoev_del(loop, fd);
	close(fd);
}

static void rw_callback(picoev_loop *loop, int fd, int events, void *cb_arg) {
	(void)cb_arg;
	if (events & PICOEV_TIMEOUT) {
		close_conn(loop, fd);
		idx[fd] = 0;
		return;
	} else if (events & PICOEV_READ) {
		picoev_set_timeout(loop, fd, TIMEOUT_SECS);
		char *buf = bufs + fd * MAX_READ;
		int i = idx[fd];
		int r = read(fd, buf + i, MAX_READ - i);
		if (r == 0) {
			close_conn(loop, fd);
			idx[fd] = 0;
			return;
		} else if (r == -1) {
			if (errno == EAGAIN || errno == EWOULDBLOCK) {
			} else {
				close_conn(loop, fd);
				idx[fd] = 0;
				return;
			}
		} else {
			r += i;
			const char *s = buf;
			int slen = r;
			char *out = outs + fd * MAX_WRITE;
			char *res = out + oidx[fd];
			for (;;) {
				const char *method, *path;
				size_t method_len, path_len;
				int pret = phr_parse_request_path_pipeline(s, slen, &method, &method_len, &path, &path_len);
				if (pret <= 0 && slen > 0) {
					memmove(buf, s, slen);
					idx[fd] = slen;
					oidx[fd] = (int)(res - out);
					break;
				}
				res = callback(method, path, res);
				if (pret >= slen) {
					idx[fd] = 0;
					oidx[fd] = 0;
					int n = (int)(res - out);
					if (write(fd, out, n) != n) {
						close_conn(loop, fd);
						return;
					}
					break;
				}
				// As in the original: mysubstr(buf, pret, s.len - pret), from the start of buf.
				s = buf + pret;
				slen = slen - pret;
			}
		}
	}
}

static void accept_callback(picoev_loop *loop, int fd, int events, void *cb_arg) {
	(void)events;
	int newfd = accept(fd, 0, 0);
	if (newfd != -1) {
		setup_sock(newfd);
		picoev_add(loop, newfd, PICOEV_READ, TIMEOUT_SECS, rw_callback, cb_arg);
	}
}

static void *update_date(void *arg) {
	(void)arg;
	for (;;) {
		date = get_date();
		usleep(1000000);
	}
	return NULL;
}

int main(void) {
	signal(SIGPIPE, SIG_IGN);
	int fd = socket(AF_INET, SOCK_STREAM, 0);
	int flag = 1;
	setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &flag, sizeof(int));
	setsockopt(fd, SOL_SOCKET, SO_REUSEPORT, &flag, sizeof(int));
	setsockopt(fd, IPPROTO_TCP, TCP_QUICKACK, &flag, sizeof(int));
	int timeout = 10;
	setsockopt(fd, IPPROTO_TCP, TCP_DEFER_ACCEPT, &timeout, sizeof(int));
	int queue_len = 4096;
	setsockopt(fd, IPPROTO_TCP, TCP_FASTOPEN, &queue_len, sizeof(int));
	struct sockaddr_in addr = {0};
	addr.sin_family = AF_INET;
	addr.sin_port = htons(8080);
	addr.sin_addr.s_addr = htonl(INADDR_ANY);
	if (bind(fd, (struct sockaddr *)&addr, sizeof addr) != 0 || listen(fd, SOMAXCONN) != 0) {
		perror("listen");
		return 1;
	}
	setup_sock(fd);
	picoev_init(MAX_FDS);
	picoev_loop *loop = picoev_create_loop(MAX_TIMEOUT);
	bufs = malloc(MAX_FDS * MAX_READ + 1);
	outs = malloc(MAX_FDS * MAX_WRITE + 1);
	date = get_date();
	pthread_t t;
	pthread_create(&t, NULL, update_date, NULL);
	picoev_add(loop, fd, PICOEV_READ, 0, accept_callback, NULL);
	for (;;) picoev_loop_once(loop, 1);
}
