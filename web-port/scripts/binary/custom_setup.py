# Runs the game's own object setup for every object id and records what it
# stores into the object: type, default z order / layer, box size and scale,
# radius, rotation speed. Output: scripts/binary/custom-setup-22.txt (the 2.2
# ids OpenGD's table predates), which gen-objects-extra.mjs reads.
#
#   python3 custom_setup.py <GeometryDash.exe 2.2081> <toolbox-frames.json> <opengd-object.json> > custom-setup-22.txt
#
# Needs the `unicorn` package (GD_UNICORN_PATH may point at a directory that has it).
#
# Windows 2.2081, image base 0x140000000:
#   0x1a4f70  EnhancedGameObject::customSetup — the rotating objects (saws,
#             wheels) get type, radius and spin here; every other id falls to
#   0x190e20  GameObject::customSetup — a switch over the id (read from +0x40c)
#   0x1c3300, 0x1a7280  helpers the first calls (per-id values, spin setup)
# Every other call is stubbed to return 0. Fields, by offset in the object:
#   +0x3a0 type (GameObjectType)   +0x420 default z order   +0x464 default z layer
#   +0x2fc/+0x300 box width/height +0x394/+0x398 box scale  +0x38c radius
#   +0x584 rotation speed          +0x514 the 2.2 pixel-art class
# The radius is run twice with a different sprite width to tell a fixed radius
# (`r`) from a fraction of the sprite's width (`rf`).
import os, sys, struct, json
if os.environ.get('GD_UNICORN_PATH'):
    sys.path.insert(0, os.environ['GD_UNICORN_PATH'])
from unicorn import *
from unicorn.x86_const import *

exe = open(sys.argv[1], 'rb').read()
toolbox = json.load(open(sys.argv[2]))
opengd = json.load(open(sys.argv[3]))

IMG = 0x140000000
pe = struct.unpack_from('<I', exe, 0x3c)[0]
nsec = struct.unpack_from('<H', exe, pe + 6)[0]
opt = struct.unpack_from('<H', exe, pe + 20)[0]
size_image = struct.unpack_from('<I', exe, pe + 24 + 56)[0]
secs = []
for i in range(nsec):
    o = pe + 24 + opt + i * 40
    vsize, va, rsize, roff = struct.unpack_from('<IIII', exe, o + 8)
    secs.append((va, vsize, roff, rsize))

FN = IMG + 0x1a4f70
RANGES = [(IMG + 0x1a4f70, IMG + 0x1a6387), (IMG + 0x190e20, IMG + 0x1948dc),
          (IMG + 0x1c3300, IMG + 0x1c3db8), (IMG + 0x1a7280, IMG + 0x1a730c)]
STOP, OBJ, OBJ_SIZE, STACK = 0x70000000, 0x20000000, 0x2000, 0x30000000

uc = Uc(UC_ARCH_X86, UC_MODE_64)
uc.mem_map(IMG, (size_image + 0xfff) & ~0xfff)
for va, vsize, roff, rsize in secs:
    uc.mem_write(IMG + va, exe[roff:roff + min(rsize, vsize)])
uc.mem_map(OBJ, 0x10000)
uc.mem_map(STACK, 0x100000)
uc.mem_map(STOP, 0x1000)
uc.mem_write(STOP, b'\xc3' * 0x1000)
writes = {}

def on_write(u, access, addr, size, val, ud):
    if OBJ <= addr < OBJ + OBJ_SIZE:
        writes[addr - OBJ] = val & ((1 << (size * 8)) - 1)

def on_unmapped(u, access, addr, size, val, ud):
    try:
        u.mem_map(addr & ~0xfff, 0x1000)
        if access == UC_MEM_FETCH_UNMAPPED:
            u.mem_write(addr & ~0xfff, b'\xc3' * 0x1000)
    except UcError:
        return False
    return True

def on_code(u, addr, size, ud):
    if addr == STOP or any(a <= addr < b for a, b in RANGES):
        return
    # a call out of the functions under test: return 0 at once
    rsp = u.reg_read(UC_X86_REG_RSP)
    ret = struct.unpack('<Q', bytes(u.mem_read(rsp, 8)))[0]
    u.reg_write(UC_X86_REG_RSP, rsp + 8)
    u.reg_write(UC_X86_REG_RAX, 0)
    u.reg_write(UC_X86_REG_RIP, ret)

uc.hook_add(UC_HOOK_MEM_WRITE, on_write)
uc.hook_add(UC_HOOK_MEM_READ_UNMAPPED | UC_HOOK_MEM_WRITE_UNMAPPED | UC_HOOK_MEM_FETCH_UNMAPPED, on_unmapped)
uc.hook_add(UC_HOOK_CODE, on_code)

def run(oid, width):
    uc.mem_write(OBJ, b'\0' * 0x10000)
    uc.mem_write(OBJ + 0x2fc, struct.pack('<ff', width, width))
    uc.mem_write(OBJ + 0x40c, struct.pack('<i', oid))
    rsp = STACK + 0x80000
    uc.mem_write(rsp, struct.pack('<Q', STOP))
    uc.reg_write(UC_X86_REG_RSP, rsp)
    uc.reg_write(UC_X86_REG_RCX, OBJ)
    writes.clear()
    uc.emu_start(FN, STOP, count=400000)
    return dict(writes)

f32 = lambda x: round(struct.unpack('<f', struct.pack('<I', x))[0], 4)
rows = []
for key in sorted(toolbox, key=int):
    if key in opengd or toolbox[key].startswith('edit_'):
        continue
    w, w2 = run(int(key), 1.0), run(int(key), 2.0)
    e = ['t%d' % w[0x3a0] if 0x3a0 in w else 't-',
         'z%d' % (w[0x420] - (1 << 32) if w[0x420] >= 1 << 31 else w[0x420]) if 0x420 in w else 'z-',
         'l%d' % w[0x464] if 0x464 in w else 'l-']
    if 0x2fc in w and f32(w[0x2fc]) != 1: e.append('w%g' % f32(w[0x2fc]))
    if 0x300 in w and f32(w[0x300]) != 1: e.append('h%g' % f32(w[0x300]))
    if 0x394 in w: e.append('sx%g' % f32(w[0x394]))
    if 0x398 in w: e.append('sy%g' % f32(w[0x398]))
    if 0x38c in w: e.append(('r%g' if w2.get(0x38c) == w[0x38c] else 'rf%g') % f32(w[0x38c]))
    if 0x584 in w: e.append('rot%g' % f32(w[0x584]))
    for a in (0x415, 0x425, 0x514, 0x304, 0x3ef, 0x54a, 0x438, 0x4c4, 0x510):
        if w.get(a): e.append('f%x' % a)
    rows.append((int(key), ' '.join(e)))

i = 0
while i < len(rows):
    j = i
    while j + 1 < len(rows) and rows[j + 1][1] == rows[i][1] and rows[j + 1][0] == rows[j][0] + 1:
        j += 1
    print(('%d-%d' % (rows[i][0], rows[j][0]) if j > i else str(rows[i][0])) + ' ' + rows[i][1])
    i = j + 1
