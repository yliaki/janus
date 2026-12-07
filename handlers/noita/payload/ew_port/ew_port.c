/* ew_port.so: moves one listening port of the process it is preloaded into.
 *
 * Noita Entangled Worlds' proxy (noita_proxy, CLI mode) always listens for its
 * Noita on 127.0.0.1:21251, so two proxies on one machine collide. Preloaded
 * with EW_PORT_FROM=21251 EW_PORT_TO=<port>, every bind() to port EW_PORT_FROM
 * binds EW_PORT_TO instead; Noita is told the port through NP_NOITA_ADDR, which
 * the mod (ewext) honours. Nothing else changes.
 * Build: ./build.sh (gcc). Licence: MIT, part of Janus.
 */
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <dlfcn.h>
#include <netinet/in.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>

int bind(int fd, const struct sockaddr *addr, socklen_t len)
{
    static int (*real_bind)(int, const struct sockaddr *, socklen_t);
    if (!real_bind)
        real_bind = (int (*)(int, const struct sockaddr *, socklen_t))dlsym(RTLD_NEXT, "bind");
    const char *from = getenv("EW_PORT_FROM"), *to = getenv("EW_PORT_TO");
    if (addr && from && to) {
        unsigned short f = (unsigned short)atoi(from), t = (unsigned short)atoi(to);
        if (addr->sa_family == AF_INET && len >= (socklen_t)sizeof(struct sockaddr_in)) {
            struct sockaddr_in a;
            memcpy(&a, addr, sizeof a);
            if (ntohs(a.sin_port) == f) {
                a.sin_port = htons(t);
                return real_bind(fd, (const struct sockaddr *)&a, sizeof a);
            }
        } else if (addr->sa_family == AF_INET6 && len >= (socklen_t)sizeof(struct sockaddr_in6)) {
            struct sockaddr_in6 a;
            memcpy(&a, addr, sizeof a);
            if (ntohs(a.sin6_port) == f) {
                a.sin6_port = htons(t);
                return real_bind(fd, (const struct sockaddr *)&a, sizeof a);
            }
        }
    }
    return real_bind(fd, addr, len);
}
