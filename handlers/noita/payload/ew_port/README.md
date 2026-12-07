# ew_port.so

Janus's own preload library (source: `ew_port.c`, MIT like Janus; rebuild with `./build.sh`,
needs gcc). Preloaded only into Noita Entangled Worlds' proxy (`noita_proxy`, CLI mode), whose
port for its Noita is fixed at 21251: with `EW_PORT_FROM=21251 EW_PORT_TO=<port>` every
`bind()` to 21251 binds `<port>` instead, so each player's proxy gets its own port. The mod in
Noita is told the port through `NP_NOITA_ADDR`. Built on Debian 13, x86-64, glibc.
