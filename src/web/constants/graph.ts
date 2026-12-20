// Stop the engine when its remaining energy is negligible.
export const GRAPH_ALPHA_MIN = 0.001
// A caption is fully opaque when the node radius on screen reaches this size.
export const GRAPH_CAPTION_MIN_PX = 9
// A caption fades in over this range of screen radius below the full size.
export const GRAPH_CAPTION_FADE_PX = 5
// Long captions are cut to keep neighboring captions apart. Hover shows the full text.
export const GRAPH_CAPTION_MAX_CHARS = 28
// Height of one caption line on screen, used to detect overlapping captions.
export const GRAPH_CAPTION_LINE_PX = 16
// Free space around each caption on screen.
export const GRAPH_CAPTION_GAP_PX = 4
// Distance between a node and its caption on screen.
export const GRAPH_CAPTION_OFFSET_PX = 3
// Bound the work of one frame in dense graphs.
export const GRAPH_CAPTION_MAX_COUNT = 120
// Outline width that separates caption text from links and nodes.
export const GRAPH_CAPTION_HALO_PX = 3
// Keep captions readable independently of camera zoom. The digits face keeps
// numbers at the size of the rest of the interface.
export const GRAPH_CAPTION_FONT =
  '12px "Golos Text Digits", "Golos Text Variable", sans-serif'
// The sample text covers letters and digits, so both faces load.
export const GRAPH_CAPTION_FONT_SAMPLE = 'Aa 0-'
// Golos Text has no width axis, so tight tracking makes captions denser.
// A larger value makes the letters touch at 12 px.
export const GRAPH_CAPTION_LETTER_SPACING = '-0.3px'
// Animate fitting without changing the layout.
export const GRAPH_FIT_MS = 250
// Keep graph nodes away from container edges.
export const GRAPH_FIT_PADDING_PX = 36
// Keep isolated graph nodes visible.
export const GRAPH_RADIUS_BASE = 4
// Grow graph nodes with their in-degree.
export const GRAPH_RADIUS_SCALE = 3
// Keep highly connected graph nodes within a bounded radius.
export const GRAPH_RADIUS_MAX = 32
// Place disconnected new nodes outside the existing layout.
export const GRAPH_RING_GAP = 40
// Separate new neighbors without introducing random layout changes.
export const GRAPH_NEW_NODE_OFFSET = 12
// Let the first layout cool naturally.
export const GRAPH_ALPHA_DECAY = 0.08
// Cool updated layouts quickly before releasing temporary pins.
export const GRAPH_UPDATE_ALPHA_DECAY = 0.5
// Keep unrelated nodes faint but visible on hover.
export const GRAPH_DIM_ALPHA = 0.18
// Keep a gap between node circles when the collision force separates them.
export const GRAPH_COLLIDE_GAP = 2
// Smallest pointer target radius on screen, so touch can hit small nodes.
export const GRAPH_HIT_MIN_PX = 10
// Each zoom button multiplies or divides the scale by this factor.
export const GRAPH_ZOOM_STEP = 1.5
// Lowest camera scale; the force-graph default of 0.01 is too far out.
export const GRAPH_ZOOM_MIN = 0.05
// Highest camera scale; the force-graph default of 1000 is too far in.
export const GRAPH_ZOOM_MAX = 8
// Scale of 100%: one graph unit equals one CSS pixel.
export const GRAPH_ZOOM_RESET = 1
// Duration of the zoom animation started by a button.
export const GRAPH_ZOOM_MS = 150
