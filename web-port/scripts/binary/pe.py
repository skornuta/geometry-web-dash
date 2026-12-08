# Read-only helpers for sourcing from the Windows build of GD 2.2081
# (GeometryDash.exe, x86-64 PE). The Mac install moved on to 2.209, so the
# arm64 slice emu.py was written for is gone; the Geode bindings' `win 0x…`
# column gives the function RVAs for this file (image base 0x140000000).
#
#   python3 pe.py <exe> f32 <va> [<va> ...]     float constants
#   python3 pe.py <exe> f64 <va> [<va> ...]     double constants
#   python3 pe.py <exe> iat <va> [<va> ...]     which import an IAT slot holds
#   python3 pe.py <exe> bytes <va> <count>      raw bytes
#
# Disassembly itself is `llvm-objdump -d --start-address=… --stop-address=…`.
import struct
import sys

BASE = 0x140000000


class PE:
    def __init__(self, path):
        self.d = open(path, 'rb').read()
        d = self.d
        pe = struct.unpack_from('<I', d, 0x3c)[0]
        nsec = struct.unpack_from('<H', d, pe + 6)[0]
        opt = pe + 24
        table = opt + struct.unpack_from('<H', d, pe + 20)[0]
        self.sections = []
        for i in range(nsec):
            vsize, va, rsize, roff = struct.unpack_from('<IIII', d, table + i * 40 + 8)
            self.sections.append((va, max(vsize, rsize), roff))
        # data directory 1 = import table (PE32+: directories start at opt + 112)
        self.import_rva = struct.unpack_from('<I', d, opt + 112 + 8)[0]

    def off(self, va):
        rva = va - BASE if va >= BASE else va
        for sva, size, roff in self.sections:
            if sva <= rva < sva + size:
                return rva - sva + roff
        raise ValueError('address %#x is in no section' % va)

    def cstr(self, rva):
        o = self.off(rva)
        return self.d[o:self.d.index(b'\0', o)].decode('latin1')

    def imports(self):
        """IAT slot VA -> (dll, name)"""
        out = {}
        o = self.off(self.import_rva)
        while True:
            ilt, _, _, name, iat = struct.unpack_from('<IIIII', self.d, o)
            if not name:
                break
            dll = self.cstr(name)
            lo = self.off(ilt or iat)
            i = 0
            while True:
                v = struct.unpack_from('<Q', self.d, lo + i * 8)[0]
                if not v:
                    break
                out[BASE + iat + i * 8] = (dll, 'ordinal %d' % (v & 0xffff) if v >> 63 else self.cstr((v & 0x7fffffff) + 2))
                i += 1
            o += 20
        return out


def main():
    pe = PE(sys.argv[1])
    cmd = sys.argv[2]
    args = [int(a, 16) for a in sys.argv[3:]]
    if cmd == 'f32':
        for va in args:
            print('%#x  %r' % (va, struct.unpack_from('<f', pe.d, pe.off(va))[0]))
    elif cmd == 'f64':
        for va in args:
            print('%#x  %r' % (va, struct.unpack_from('<d', pe.d, pe.off(va))[0]))
    elif cmd == 'iat':
        table = pe.imports()
        for va in args:
            print('%#x  %s' % (va, '  '.join(table.get(va, ('?', 'not an import slot')))))
    elif cmd == 'bytes':
        o = pe.off(args[0])
        print(pe.d[o:o + args[1]].hex())
    else:
        sys.exit('unknown command ' + cmd)


if __name__ == '__main__':
    main()
