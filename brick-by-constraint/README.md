# Brick by Constraint

https://brick-by-constraint.hintwise.org

Turn a shape made of cubes into standard bricks you can buy and snap together.
Pick a sample and its bricks appear at once. Or open a MagicaVoxel `.vox`
file or a picture, draw the shape, or type it as layer text, and press **Make
bricks**. See the model layer by layer and in 3D, with a parts list and a file
that LDraw programs open. No sign-in is needed.

## What it does today (milestone 2 of 7)

- Six samples, from a pyramid to a letter F with a tower at one end. A click
  on one makes its bricks and brings them into view.
- Your own shape:
  - a `.vox` file from MagicaVoxel (the first model in it; a model larger
    than 48 cells on a side or 8,000 cells is scaled down to fit, and the page
    says by how much);
  - a PNG or JPEG picture, read as a height map: white is tall and black is
    empty, or the other way round with "Dark is tall"; choose the number of
    height levels (1 to 32) and one colour or the picture's own;
  - the draw editor: paint, erase or fill a layer, by mouse, touch or keyboard;
  - layer text: one `layer 0` line per layer, bottom first, then its rows,
    the north row first. `.` is an empty cell; `1` to `9` and `a` to `g` are
    the 16 colours.
  Files are read in your browser and never sent anywhere. A model is at most
  48 cells on a side and 8,000 filled cells; a file is at most 2 MB.
- **Make bricks** covers every cell with one of eleven standard bricks (1x1 to
  2x8, one brick high), one colour per brick, staggering the seams from layer
  to layer.
- **Undo** and **Redo** (also Ctrl+Z and Ctrl+Shift+Z), up to 100 changes.
  Your work is kept in this browser, so a reload brings it back; **Start
  over** empties it.
- The layer view, a 3D view with four turns and "Show up to layer", the parts
  list (part number, description, colour, count) and two downloads: the parts
  list as CSV and the model as an LDraw file.

Still to come: the check for bricks that float or hang, build steps, a search
for a better layout, a 3D view that turns by itself, and saving and sharing.

## What is stored and where

Nothing on a server yet: everything happens in your browser. Your current
model is kept in this browser's storage until you press **Start over**, so on
a shared computer, press it before you leave. Signing in (Google, or a
code by email) is there for saving and sharing, which come later. HintWise
keeps your sign-in in Supabase (US East). "Delete my account" in the
sign-in panel removes it; until the platform's account service lists this new
app, shortly after its first release, it answers with an error instead.

## One honest limitation

The bricks are chosen by a simple rule, one layer at a time. Nothing checks
yet whether the model holds together; that check, which is about how bricks
connect stud to stud and not about weight or grip, comes in milestone 3.
