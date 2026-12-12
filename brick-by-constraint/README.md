# Brick by Constraint

https://brick-by-constraint.hintwise.org

Turn a shape made of cubes into standard bricks you can buy and snap together.
Pick a sample and its bricks appear at once. Or open a MagicaVoxel `.vox`
file or a picture, draw the shape, or type it as layer text, and press **Make
bricks**. See the model layer by layer and in 3D, with a parts list and a file
that LDraw programs open. No sign-in is needed.

## What it does today (milestone 5 of 7)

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

- A check, stud by stud, for bricks that float, hang or join by one stud,
  with a verdict, "Add supports", numbered build steps and a print view.
- **Improve the layout**: a search for fewer bricks and fewer seams stacked
  over each other, and a 3D view that turns by itself.
- Signed in: **Save** keeps the model and its bricks in your account, **My
  models** lists them (open, rename, delete), and you can export everything
  as one file or delete it all.
- **Share** a saved model: anyone with the link sees its check, its 3D view,
  its build steps, its parts and the downloads, and can open a copy. There is
  no public list. **Stop sharing** ends the link.
- The About page says what is stored and how to delete it.

## What is stored and where

The bricks are made in your browser. Your current model is kept in this
browser's storage until you press **Start over**, so on a shared computer,
press it before you leave. A model you saved, or opened from your account, is
shown only while you are signed in. Signed in, what you save (the model, its
bricks, its name) and when you first and last used the app are kept in
Supabase (US East); **Export my data** and **Delete all my data** are on the
My models page. "Delete all my data" does not clear this browser's
storage. A model you share can be read by anyone who has its link. HintWise
keeps your sign-in there too. "Delete my account" in the
sign-in panel removes it; until the platform's account service lists this new
app, shortly after its first release, it answers with an error instead.

## One honest limitation

It checks how the bricks connect, stud to stud. It does not know weight, how hard studs grip, or glue. Treat it as a guide, not a guarantee.
