# Brick by Constraint

Open it here: [brick-by-constraint.hintwise.org](https://brick-by-constraint.hintwise.org)

![Start from opened and a sample picked: its bricks turning in 3D above the results, turned by hand, then its build steps](./demo.gif)

Turn a shape made of cubes into standard bricks you can buy and snap
together. You get the model layer by layer and in 3D, a check of how the
bricks hold together, numbered build steps, a parts list and a file that
LDraw programs open. Everything is worked out in your browser, and nothing
needs an account until you want to save or share.

## What it does

- **Makes bricks from a shape.** Open **Start from** and pick one of six
  samples, and its bricks appear at once. Or bring your own shape: a
  MagicaVoxel `.vox` file, a picture used as a height map, a shape you draw on
  a grid, or layer text you type. Then press **Make bricks**. Every cell is covered by one of eleven
  standard bricks, from 1x1 to 2x8, one colour to a brick, with the joints
  staggered from layer to layer as builders do.
- **Shows it turning in 3D.** Above the results, whatever tab is open, the
  whole model turns slowly so you can see it from every side. Drag it, or use
  the arrow keys on it, to turn it yourself; **Pause** stops it.
- **Checks it, stud by stud.** It says whether the model holds together, and
  marks each brick that floats (nothing under it reaches the ground), hangs
  (it holds only by a brick above it) or stands on a single stud. **Add
  supports** fills in columns under floating parts.
- **Finds a better layout.** **Improve the layout** tries other bricks for the
  same shape, for fewer bricks and fewer joints stacked over each other. It
  never makes the check worse, and **Undo** takes it back.
- **Gives you the build steps.** The **Steps** tab shows the model growing,
  twelve bricks at most to a step, with the parts each step needs. Print it
  with the Steps tab open and you get every step on paper.
- **Gives you the parts.** The **Parts** tab lists each brick with its part
  number, colour and count, and **Parts list (CSV)** downloads it for a
  spreadsheet or a parts shop.
- **Saves and shares, if you sign in.** **Save** keeps a model in your
  account, **My models** lists them, and **Share** makes a link that anyone
  can open to see the check, the 3D view and the steps, and build it too.

## Who it is for

People who build their own models and want to know what bricks to buy and in
what order to put them together; voxel artists who want a model on the shelf;
and teachers and students who want to see a graph search and a stability
check do real work.

## How to use it

**With a file from MagicaVoxel.** In MagicaVoxel, save your model (it is a
`.vox` file already). In Brick by Constraint, open **Start from**, press
**Open a .vox file** and choose it, or drop the file on the page. The first model in the file is read.
A model larger than 48 cells on a side, or with more than 8,000 cells, is
scaled down to fit, and the page says by how much. MagicaVoxel's colours are
matched to the nearest of the 16 brick colours. Then press **Make bricks**.

**With a picture.** Open **Start from**, press **Open a picture** and choose
a PNG or a JPEG. White
is tall and black is empty; tick **Invert (Dark is tall)** for the other way
round. Choose how many **Height levels** (1 to 32) and one colour or the
picture's own.

**By drawing.** Open **Start from** and press **Draw**, pick a colour and paint the cells of each
layer, by mouse, touch or keyboard.

**Opening the LDraw file.** Press **LDraw file** to download the model as an
`.ldr` file. Open it in a free LDraw program such as LeoCAD or LDView: you see
the model in 3D, step by step in the same order as the Steps tab, with every
part named.

Your work stays in this browser when you reload the page. **Start over**
empties it.

## What is stored and where

- The bricks are made in your browser. Files you open are read there and
  never sent anywhere.
- Your current model is kept in this browser's storage until you press
  **Start over**, so on a shared computer, press it before you leave. A model
  you saved, or opened from your account, is shown only while you are signed
  in.
- Signed in, what you save (each model's name, its cubes, its bricks and
  their numbers) and when you first and last used the app are kept in
  Supabase, in the United States (US East). Nothing is scanned or sold.
- A model you share can be read by anyone who has its link. There is no
  public list of shared models.
- Page views are counted without cookies: the count keeps the page, not who
  you are.

## How to delete your data

- **Stop sharing**, on My models, ends a link at once.
- **Export my data**, on My models, downloads everything your account keeps
  in one file.
- **Delete all my data**, on My models, removes your saved models, their
  links and the record of your visits. Your account stays. It does not clear
  this browser: press **Start over** for that.
- **Delete my account**, in the sign-in panel, removes your data in every
  HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe, and your
  sign-in unless another app on the same sign-in still uses it (it tells you).
  It does not reach those five: if you used any of them, delete what you made
  there, or email support@hintwise.org.

## One honest limitation

It checks how the bricks connect, stud to stud. It does not know weight, how
hard studs grip, or glue. Treat it as a guide, not a guarantee.

The check is about connections, not physics: a tall model that "holds
together" here can still tip over, and a long overhang can still sag. The
bricks are the eleven standard ones, one layer high; there are no plates,
tiles or slopes.

## Words used

- **LDraw**: A free, open file format and parts library for brick models.
  Free programs such as LeoCAD and LDView open an .ldr file and show the
  model, its steps and its parts.
- **Voxel**: A cube in a 3D grid, like a pixel with depth. MagicaVoxel is a
  free program for drawing with them, and it saves .vox files.
- **Stud**: A round bump on top of a brick. A brick holds to the one below
  where its underside meets that brick’s studs.
- **Stacked seam**: A joint between two bricks that sits right above a joint
  in the layer below. A wall whose seams stack is weaker, so builders stagger
  them.

The About page in the app has the full lists: the eleven bricks with their
part numbers, the 16 colours, the limits and the keyboard keys.

## License

MIT (see LICENSE).
