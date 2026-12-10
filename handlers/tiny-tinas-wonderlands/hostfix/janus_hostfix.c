// janus_hostfix.so — LD_PRELOAD for Wine games that advertise "their own
// address" by resolving the machine's hostname. Debian/Ubuntu map the
// hostname to 127.0.1.1 in /etc/hosts; a game advertising 127.0.1.1 can't be
// joined (another PC would send to itself; another copy on this PC gets the
// replies from 127.0.0.1 and drops them). Lookups of this machine's own
// hostname return its first non-loopback IPv4 address instead (127.0.0.1
// without network). Everything else is passed through untouched.
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <dlfcn.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netdb.h>
#include <netinet/in.h>
#include <stdio.h>
#include <string.h>
#include <strings.h>
#include <unistd.h>

static int is_own_host(const char *name, char *ip, size_t iplen) {
    char host[256];
    if (!name || gethostname(host, sizeof host) != 0) return 0;
    host[sizeof host - 1] = 0;
    size_t hl = strlen(host);
    // "host" or "host.domain"
    if (strcasecmp(name, host) != 0 &&
        !(strncasecmp(name, host, hl) == 0 && name[hl] == '.')) return 0;
    snprintf(ip, iplen, "127.0.0.1");
    struct ifaddrs *ifs, *i;
    if (getifaddrs(&ifs) == 0) {
        for (i = ifs; i; i = i->ifa_next) {
            if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET) continue;
            if ((i->ifa_flags & IFF_LOOPBACK) || !(i->ifa_flags & IFF_UP)) continue;
            inet_ntop(AF_INET, &((struct sockaddr_in *)i->ifa_addr)->sin_addr, ip, iplen);
            break;
        }
        freeifaddrs(ifs);
    }
    return 1;
}

int getaddrinfo(const char *node, const char *service, const struct addrinfo *hints,
                struct addrinfo **res) {
    static int (*real)(const char *, const char *, const struct addrinfo *, struct addrinfo **);
    if (!real) real = dlsym(RTLD_NEXT, "getaddrinfo");
    char ip[64];
    if (is_own_host(node, ip, sizeof ip)) node = ip;
    return real(node, service, hints, res);
}

struct hostent *gethostbyname(const char *name) {
    static struct hostent *(*real)(const char *);
    if (!real) real = dlsym(RTLD_NEXT, "gethostbyname");
    char ip[64];
    if (is_own_host(name, ip, sizeof ip)) name = ip;
    return real(name);
}

int gethostbyname_r(const char *name, struct hostent *ret, char *buf, size_t buflen,
                    struct hostent **result, int *h_errnop) {
    static int (*real)(const char *, struct hostent *, char *, size_t, struct hostent **, int *);
    if (!real) real = dlsym(RTLD_NEXT, "gethostbyname_r");
    char ip[64];
    if (is_own_host(name, ip, sizeof ip)) name = ip;
    return real(name, ret, buf, buflen, result, h_errnop);
}

int gethostbyname2_r(const char *name, int af, struct hostent *ret, char *buf, size_t buflen,
                     struct hostent **result, int *h_errnop) {
    static int (*real)(const char *, int, struct hostent *, char *, size_t, struct hostent **, int *);
    if (!real) real = dlsym(RTLD_NEXT, "gethostbyname2_r");
    char ip[64];
    if (af == AF_INET && is_own_host(name, ip, sizeof ip)) name = ip;
    return real(name, af, ret, buf, buflen, result, h_errnop);
}
