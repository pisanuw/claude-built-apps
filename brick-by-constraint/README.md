# Brick by Constraint

https://brick-by-constraint.hintwise.org

Turn a shape made of cubes into standard bricks you can buy and snap together.
Pick a sample (or type the shape as layer text), press **Make bricks**, and
see the model layer by layer, with a parts list and a file that LDraw
programs open. No sign-in is needed.

## What it does today (milestone 1 of 7)

- Six samples, from a pyramid to a letter F with a tower at one end.
- Layer text: one `layer 0` line per layer, bottom first, then its rows, the
  north row first. `.` is an empty cell; `1` to `9` and `a` to `g` are the 16
  colours. A model is at most 48 cells on a side and 8,000 filled cells.
- **Make bricks** covers every cell with one of eleven standard bricks (1x1 to
  2x8, one brick high), one colour per brick, staggering the seams from layer
  to layer.
- The layer view, the parts list (part number, description, colour, count)
  and two downloads: the parts list as CSV and the model as an LDraw file.

Still to come: your own `.vox` files and pictures, drawing, a 3D view, the
check for bricks that float or hang, build steps, a search for a better
layout, and saving and sharing.

## What is stored and where

Nothing yet: everything happens in your browser. Signing in (Google, or a
code by email) is there for saving and sharing, which come later. HintWise
keeps your sign-in in Supabase (US East). "Delete my account" in the
sign-in panel removes it; until the platform's account service lists this new
app, shortly after its first release, it answers with an error instead.

## One honest limitation

The bricks are chosen by a simple rule, one layer at a time. Nothing checks
yet whether the model holds together; that check, which is about how bricks
connect stud to stud and not about weight or grip, comes in milestone 3.
