"""Provisional switch-box enclosure, millimetres. Replace assumptions from measured PCB."""
from build123d import *

# Reference PCB and fit assumptions
board_l = 50.0
board_w = 35.0
board_t = 1.6
side_clearance = 0.5
wall = 2.0
floor = 2.0
lid_t = 2.0
underside_clearance = 3.0
top_component_height = 8.0
top_clearance = 1.0

inner_l = board_l + 2 * side_clearance
inner_w = board_w + 2 * side_clearance
outer_l = inner_l + 2 * wall
outer_w = inner_w + 2 * wall
tray_h = floor + underside_clearance + board_t + top_component_height + top_clearance
board_z = floor + underside_clearance

# The open tray and a separate slip-on cover are shown in assembled position.
tray = Box(outer_l, outer_w, tray_h, align=(Align.CENTER, Align.CENTER, Align.MIN))
void = Pos(0, 0, floor) * Box(inner_l, inner_w, tray_h-floor+0.1,
                                  align=(Align.CENTER, Align.CENTER, Align.MIN))
tray = tray - void

# Four edge ledges support the board without assuming mounting holes.
for x in (-board_l/2+5, board_l/2-5):
    for y in (-board_w/2, board_w/2):
        ledge = Pos(x, y, board_z-1) * Box(6, 3, 1,
                    align=(Align.CENTER, Align.CENTER, Align.MIN))
        tray = tray + ledge

# Provisional USB-C cable opening on the short edge. Relocate to measured connector.
usb_opening = Pos(outer_l/2-wall/2, 0, board_z-1) * Box(wall+1, 10, 6,
                    align=(Align.CENTER, Align.CENTER, Align.MIN))
tray = tray - usb_opening

# One continuous opening exposes a PCB-edge screw-terminal row for home wiring.
# Confirm the terminal pitch, housing envelope, wire bend space, and actual PCB
# location before printing. Removing the cover gives screwdriver access above.
terminal_opening_width = 44.0
terminal_opening_height = 8.0
terminal_opening_bottom = 5.0
terminal_opening = Pos(0, -outer_w/2+wall/2, terminal_opening_bottom) * Box(
    terminal_opening_width, wall+1, terminal_opening_height,
    align=(Align.CENTER, Align.CENTER, Align.MIN))
tray = tray - terminal_opening

# Independent print: the cover plate carries an external skirt that locates
# around the tray rim. The radial gap is a provisional FDM fit allowance.
skirt_gap = 0.35
skirt_wall = 1.2
skirt_depth = 2.5
skirt_inner_l = outer_l + 2 * skirt_gap
skirt_inner_w = outer_w + 2 * skirt_gap
cover_l = skirt_inner_l + 2 * skirt_wall
cover_w = skirt_inner_w + 2 * skirt_wall
plate = Pos(0, 0, tray_h) * Box(cover_l, cover_w, lid_t,
                   align=(Align.CENTER, Align.CENTER, Align.MIN))
skirt_outer = Pos(0, 0, tray_h-skirt_depth) * Box(cover_l, cover_w, skirt_depth,
                   align=(Align.CENTER, Align.CENTER, Align.MIN))
skirt_cavity = Pos(0, 0, tray_h-skirt_depth-0.1) * Box(skirt_inner_l, skirt_inner_w, skirt_depth+0.2,
                   align=(Align.CENTER, Align.CENTER, Align.MIN))
lid = plate + (skirt_outer - skirt_cavity)
# Thumb notch in one side of the skirt for cover removal.
notch = Pos(0, -cover_w/2, tray_h-skirt_depth) * Box(10, skirt_wall+0.5, skirt_depth,
                   align=(Align.CENTER, Align.CENTER, Align.MIN))
lid = lid - notch

# Separate reference envelopes; positions are placeholders, not a PCB layout.
pcb = Pos(0, 0, board_z) * Box(board_l, board_w, board_t,
                  align=(Align.CENTER, Align.CENTER, Align.MIN))
esp32 = Pos(-9, 0, board_z+board_t) * Box(18, 25, 4,
                  align=(Align.CENTER, Align.CENTER, Align.MIN))
power = Pos(13, 0, board_z+board_t) * Box(16, 18, 8,
                  align=(Align.CENTER, Align.CENTER, Align.MIN))
terminal_row = Pos(0, -15, board_z+board_t) * Box(42, 5, 7,
                  align=(Align.CENTER, Align.CENTER, Align.MIN))

emit_part("base_tray", tray)
emit_part("removable_lid", lid)
emit_part("pcb_reference", pcb)
emit_part("esp32_envelope", esp32)
emit_part("power_envelope", power)
emit_part("screw_terminal_envelope", terminal_row)
