# A serial port (pty) joined to a TCP socket, for testing USB serial without hardware
import os, pty, socket, select, sys, tty
m, s = pty.openpty(); tty.setraw(m); tty.setraw(s); print(os.ttyname(s)); sys.stdout.flush()
c = socket.create_connection(('127.0.0.1', int(sys.argv[1])))
while True:
    r, _, _ = select.select([m, c], [], [])
    if m in r: c.sendall(os.read(m, 4096))
    if c in r:
        d = c.recv(4096)
        if not d: break
        os.write(m, d)
