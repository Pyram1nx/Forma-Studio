# Changelog

Each `## <version>` section becomes the release notes shown in the app's update prompt.

## Unreleased

- **Marquee select on phones**: hold a finger still on the canvas for one second. A sign pops up above it; drag from
  there to box-select. What the box fully covers is added to the selection; if all of it was selected already, it is deselected.
- **Review in 3D**: Review now shows your design cut into a sheet of real-looking wood, every cut at its own depth.
  Orbit it, set the sheet's thickness, and pick the wood; both are saved with the design.
- **Your woods everywhere**: wood presets you save now sync to your account, for 3D Carve, Joinery and Review alike.
- **Wood in Joinery**: the 3D joint is drawn in the 3D Carve's woods, end grain included, with the same Customize panel.
- **3D Carve, redone**: the model fills the screen and the long settings panel is gone. Six tools on the left (Size,
  Sides, Bits, Bridges, Cut Order, Fine Tuning) each open one small card, and the bar at the bottom creates the cut
  paths, steps through the cuts and plays them. Drop in a model and it opens straight away, with no setup steps first.
  On phones the tools sit in a named row along the bottom.
- **3D Carve replay**: each cut now plays on the block as the cuts before it left it, both faces included, and the bit
  only follows the paths in that cut's files. A cut with nothing left to do says so in Cut Order. A straight wall is
  one cut at its full depth, as in the files, and the bit winds down to it as Auto Pass does; with separate depth
  passes on, it plays pass by pass. The view draws only the paths that are cut.
  The bit turns slowly enough to see, also while you drag the timeline.
- **Sign in on a local copy**: running Forma Studio yourself with `npm run dev` now signs in with your normal account.
- **Units in the bit form**: switch between inches and mm while you add or edit a bit.
- **Forgot password?** Get a code by email and choose a new password. Your other devices are signed out.
- **Everything saves to your account**: Systainers, joints, 3D carves, traces, tape presets and custom bits now
  sync next to your studio designs. Bits added on two devices are merged, so neither device loses any.
- **Cloud icon**: signed in, a small cloud beside the logo shows how saving stands: arrows turn while it saves, then
  a check mark. It replaces the orange dot, and the Forma menu has it in words under Download Design File. Changes
  save 3 seconds after you stop, and at least every 20 seconds while you keep working.
- **3D carves are kept**: sizes, bits, sides, bridges and a picture of the part are saved as you work, under
  **3D carves** in your account. Light models are saved too; for a heavy one, add the file again and carry on.
- **Tape generator, redone**: a simpler page with the sheet up front, a pager for further sheets with no repeated
  dominoes, and **presets** to keep the setups you print often.
- **Your Systainers and joints** are listed on their own pages, to open or delete.

- **3D Carve cut paths**: extra stock under the model is cleared from the Bottom face, walls come out to size below
  the finer bit's reach, floors and ledges at any height are cut flat, and no bridge is cut deeper than the bit reaches.
  Side depths are right on layered jobs, and manual depth passes on side faces start at the stock face. Finer and
  V-bits no longer re-cut cleared areas. The bridge release comes last of all, and Add to Design includes it.

- **Systainer Insert undo / redo**: round buttons under the Forma logo as in the studio, each on a see-through circle so it stands out from the view.
- **Systainer button**: the Systainer Insert's size and foam thickness card now opens from a Systainer button in the left toolbar. Trace left the toolbar; it is still in Add Gear.
- **Systainer Insert on phones**: the tools sit in a named row along the bottom, settings cards open
  only when you ask for them, the top controls fit in two rows and the case fits the screen.

- **Done button for Pen and Pencil on phones**: a blue checkmark beside the Pen / Pencil switch puts the
  tool away. An open Pen path with two or more points is kept.

- **New icons**: the general buttons, the Design, Plan and Review tabs and ShapeShifter have our own icons,
  drawn as one set.

- **Rotate on the canvas**: drag the dot above a selection to rotate it about its anchor, with the
  angle shown beside it. The square on the opposite edge turns only the selection box around the
  shape, so its sizes and resize handles can follow any edge. Hold **Ctrl** (or **⌘**) to snap to 5°
  steps, there and when dragging the units of the **Rotation** field. The box now turns with a rotated shape,
  so a rotated rectangle keeps its width, height and radius when resized.

- **Curve** modifier: make text follow a line, path, circle or any other shape. Pick the curve on the
  canvas, then set letter **Spacing**, **Align**, whether it sits **Above**, in the **Middle** or
  **Below** the curve, **Raise**, **Slide**, **Flip side** and **Bend letters**. The text stays linked
  to the curve. **Array** can now go **Along** a curve too, spreading its copies evenly over it.

- **Drag to change numbers**: drag a number field's units (in, mm, º) left or right to slide its
  value. Hold **Shift** at any point in the drag for finer steps, keep going past the edge of the
  screen with a mouse, or right-click while dragging to put the old value back. Sliding a shape's
  width or height past zero mirrors it.

- **File Import** now opens a pop-up like Shaper Studio's: drag a file in or **Select File** (20MB
  max), or add a saved design or trace to the open design from **My Files**.

- **Modifiers** in the studio's left toolbar: add an **Array**, **Circular Array**, **Mirror** or
  **Offset** to the selected object. They stay editable: change their values, switch them off,
  reorder or remove them at any time, or **Apply modifiers** to turn the result into plain paths.
  Offset has three results: **Offset** (the new outline alone), **Cutout** (the band between it and
  the original) and **Layered** (the original on top of the new outline, moving as one object).
  Mirror copies to any mix of Left, Right, Up and Down, and starts with no gap.

- **Edit inside a group**: double-click a group to open it, then select, move, resize, restyle, align,
  duplicate or delete its objects one by one. The rest of the design fades while it is open. Press
  **Esc** or click away to leave. Box joints and 3D carves still act as a whole.

- **Scribble** now places each stroke as its own shape, grouped together, instead of one merged shape.

- **Undo with the Pen** takes back the points of the path you are drawing, one at a time. Only when
  none are left does another Undo step back through the design, and that puts the Pen away. With the
  **Pencil**, Undo and Redo take back and restore whole strokes, and the Pencil stays out.

- **Edit Points** can select several points: drag a box (from anywhere off the path) or Shift-click,
  then drag, nudge or delete them together. Only a click away, not a drag, leaves the editor.

- **Align** in the studio's bottom toolbar: with two or more objects selected, line them up left,
  centre, right, top, middle or bottom, relative to the selection, in one undo step. A group moves
  as one object; locked references stay put. In **Edit Points**, the same button lines up the picked
  points, handles and all.

- **Edit Points** has new tools in the settings panel: the six alignments, and a curve type for the
  picked points (no curve, parallel arms of equal length, parallel arms of their own lengths, or
  free arms).
- **Snapping** while drawing with the Pen and while moving points now also reaches the path's own
  points and segments, following the snap settings in the Design menu.

- **The Draw tool is gone** from the studio; the Pen tool covers it (click for corners, drag for
  curves). **P** now picks the Pen. Paths drawn earlier are unchanged.

- **Desktop app updates** install inside the app: an **Update to x.y.z** button in the home
  sidebar, the studio toolbar and Settings → Updates downloads the new version, saves your designs,
  installs it and reopens the app. No installer to download by hand. The app checks a few seconds
  after it opens and every six hours (it can be turned off in Settings).
- **Trace** in the desktop app always finishes, offline included: if the tracing helper can't start
  in the system's web view, the trace runs in the app itself instead of waiting forever. The camera
  now works in the desktop app on macOS and Linux, for the live view and Shaper Trace's lens
  calibration.

- **Joinery** now makes three joints, each previewed in 3D with labelled boards: dovetails with a
  dovetail bit, **fine-pin dovetails** cut with straight bits only (pins as fine as your smallest bit,
  any slope), and **Knapp (pin-and-cove) joints** for drawers, with coves or a straight end, round or
  slot dowels, and an option to hide the joint behind a skin. Every number has an automatic value you
  can override; the fit (glue gap, proud, round or chiselled corners) is tucked under Fine-tune, and a
  cut card lists which board, bit and depth to cut in order. Click a layout to enlarge it.

- **On phones and tablets**, taps in ShapeShifter (and the other full-screen modes) now register even
  when the finger drifts a little, so fragments pick up in the same blue as on the desktop; a tap no
  longer sticks the grey hover fill on a fragment.

- **3D Carve, Joinery and Systainer Insert** now have pages of their own at `/3d-carve`,
  `/joinery` and `/systainer`, so they can be bookmarked and linked to. The studio's tool rail and
  menu go there; **Add to Design** brings the shapes back into the design you had open (still one
  undo step), and closing a tool returns to the studio.

- **Saving** is now local-first and keeps everything: designs are stored in the browser's own database
  (no more 20-design limit) and survive closing the browser, along with presets, your bit kit and the
  Systainer layout. Designs made without an account and each account's designs are kept apart on the
  device: signing in shows the account's designs, signing out brings your own back.
- **Accounts** now sync designs, presets and your bit kit across devices in the background, offline
  included. If a design was changed on two devices, both versions are kept. Signed in, you can copy the
  designs you made without an account into the account. Accounts can be deleted from the account page.

- **Snapping** now behaves like Shaper Studio's. A moved selection lines up its left, right and centre
  (not just the anchor) with other shapes' bounding box and centre lines within 12 px, and grid lines
  within 6 px; whichever is nearest wins on each axis. Edge handles snap the dragged edge while
  resizing (corners don't), the pen tool snaps its points the same way, Shift locks a move to an
  axis or a 45° diagonal, and Ctrl (or Alt) holds snapping off. Guides now run between the two
  shapes. The Points, Midpoints, Edges and Origin targets stay as extra snap targets.

- **Files** are now saved as `.forma`. Older `.formastudio` and `.shaperstudio` files still open. The desktop app identifier is now `app.formastudio.desktop`.

- **Polygon** now starts as a pentagon on a 0.5 in circle with the size fields
  linked, always sits on a flat edge, and the side count is a − / + stepper (3 and up) that keeps
  the shape's stretch. Rounding a corner keeps the bounding box in place, the radius "+" opens the
  field with the presets list beside the panel, and the box joint channel under the pocket is now
  1.2 × the bit diameter deep.
- **Compass template** is now a rose of 2n facets with spokes to every
  tip and notch, tips rounded to the exact outer diameter, and limits between the
  outer diameter, inner diameter, tip radius and point count. The star centre stays put when the
  point count changes. Dragging a shape no longer snaps to every tiny step along a curve, so
  lining a shape up with a rounded one (or the origin) is easy.
- **Bit gallery** (route `/bits`, the home window's Bits page, and the studio menu): Shaper's full
  20-bit catalogue with product photos, specs and product links. Mark which bits you own
  (with quantity and your own notes), add bits that are not in the catalogue, and ask "what bit
  should I use?" for a cut. The Plan panel's bit library and 3D Carve suggest from the bits you
  own. Ownership is kept in this browser; photos load from Shaper's site (run
  `node scripts/fetch-bit-images.mjs` to keep local copies for offline use).
- **3D Carve**: models built from many touching pieces or with very fine detail (terrain and
  terraced exports, for example) no longer get cut too deep or lose parts of their outline. The
  model slicer now follows the mesh's own edges instead of snapping nearby points together, and
  heights that land exactly on a flat face no longer leave slivers.

## 0.1.0

- First desktop release for macOS, Windows and Linux.
- Save and open `.shaperstudio` files with the native file dialogs.
- Checks for updates when the app opens and asks before installing. Release notes are one click away.
- Optional accounts: create an account or sign in with email and password.
