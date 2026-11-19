
// Book cover template — receives all variables from _data.typ
#import "_data.typ": *

// -- Page setup --
#set page(
    width: total_width,
    height: total_height,
    margin: 0mm,
)

#set text(font: font_body_family)
#set quote(block: true)
#show quote: set pad(x: 3em)

// ============================================================
// Helper functions
// ============================================================

#import "_helpers.typ": *


// ============================================================
// Layer 1 — Background fills
// ============================================================

#place(
    top + left,
    rect(
        width: total_width,
        height: total_height,
        fill: if has_front_gradient {
            // One smooth blend across the spread, from the dark end at the back's bottom-left
            // through the base colour to the light end at the front's top-right
            gradient.linear(
                (color_front_gradient_start, 0%),
                (color_front_bg, 50%),
                (color_front_gradient_end, 100%),
                angle: -40deg,
            )
        } else {
            color_front_bg
        },
    ),
)


#if has_pattern {
    let tiled = pattern(
        size: (pattern_tile_w, pattern_tile_h),
        image("pattern.svg", width: pattern_tile_w, height: pattern_tile_h),
    )
    place(
        top + left,
        rect(width: total_width, height: total_height, fill: tiled),
    )
}


// ============================================================
// Border round the front face (drawn here or as Layer 2d)
// ============================================================

// Drawn into the front face inset by border_inset (and clear of spiral holes on the spine side),
// from the borders module build_files adds only when there's a border
#let draw_border() = {
    import "_borders.typ": border
    place(
        top + left,
        dx: front_x + spiral_margin + border_inset,
        dy: bleed + border_inset,
        box(
            width: face_width - spiral_margin - 2 * border_inset,
            height: face_height - 2 * border_inset,
            border(border_id, color: color_border),
        ),
    )
}

// Below a vector background, so its artwork (a hill, say) stands in front of the frame
#if has_border and has_image and image_is_vector {
    draw_border()
}


// ============================================================
// Layer 2 — Background image
// ============================================================

#if has_image {
    if image_coverage == "full" {
        // Full spread: image covers entire canvas (back + spine + front)
        place(
            top + left,
            dx: 0mm,
            dy: 0mm,
            image(
                image_filename,
                width: total_width,
                height: total_height,
                fit: if image_is_vector { "stretch" } else { "cover" },
            ),
        )
    } else if image_coverage == "painted" or image_coverage == "feature" {
        // Painted/feature: image inset on the front cover at its own aspect ratio, as large as
        // fits in a box with 15mm side margins, starting a third of the way down and half the
        // face's height tall, centred in that box (sync: index.ts and dpi.ts inset box)
        let box_w = face_width - 30mm
        let box_h = face_height * 0.5
        context {
            // Fit the image's natural aspect ratio inside the box (like object-fit: contain)
            let natural = measure(image(image_filename))
            let ratio = natural.width / natural.height
            let (w, h) = if ratio > box_w / box_h {
                (box_w, box_w / ratio)
            } else {
                (box_h * ratio, box_h)
            }
            let inset = if image_coverage == "feature" {
                // Feature: rounded corners via box clip, the radius 4% of the image's shorter side
                // so it looks the same at any size (~6mm on an A4 cover)
                box(width: w, height: h, radius: calc.min(w, h) * 0.04, clip: true,
                    image(image_filename, width: w, height: h, fit: "stretch"))
            } else {
                // Painted: the frame was already composited at this aspect ratio by frame_fn
                image(image_filename, width: w, height: h, fit: "stretch")
            }
            place(
                top + left,
                dx: front_x + 15mm + (box_w - w) / 2,
                dy: bleed + face_height * (1/3) + (box_h - h) / 2,
                inset,
            )
        }
    } else if image_coverage == "front_partial" {
        // Lower 2/3: image covers the full front face width, bottom 2/3 of height, flush to the bottom trim edge
        let w = face_width
        let h = face_height * (2 / 3)
        place(
            top + left,
            dx: front_x,
            dy: bleed + face_height - h,
            image(
                image_filename,
                width: w,
                height: h,
                fit: "cover",
            ),
        )
    } else {
        // Front only: image covers the front panel including all bleed margins
        place(
            top + left,
            dx: front_x,
            dy: 0mm,
            image(
                image_filename,
                width: face_width + bleed,
                height: total_height,
                fit: if image_is_vector { "stretch" } else { "cover" },
            ),
        )
    }
}


// ============================================================
// Layer 2b — Icon on front cover
// ============================================================

// Only the offset icon is drawn here, behind the text; one in a top/middle/bottom box is stacked
// with that box's text in Layer 5
#if has_icon and icon_position == "offset" {
    // Large, scaled by the user's size multiplier (1.0 = default)
    let icon_size = calc.min(face_height * 0.375, face_width * 0.6) * icon_size_mod
    // Towards the bottom-right, slightly overflowing the trim edge
    place(
        bottom + left,
        dx: front_x + (face_width - icon_size) + (icon_size * 0.15),
        dy: bleed * -1 + (icon_size * 0.15),
        image("icon_main.svg", width: icon_size, height: icon_size),
    )
}


// ============================================================
// Layer 2c — Spine background
// ============================================================

// Spine background (only when spread has a spine) — drawn after pattern so it covers it
#if has_spine and color_spine_bg != none {
    place(
        top + left,
        dx: spine_x,
        dy: 0mm,
        rect(width: spine_width, height: total_height, fill: color_spine_bg),
    )
}


// ============================================================
// Layer 2d — Border round the front face (when not already drawn below a vector background)
// ============================================================

#if has_border and not (has_image and image_is_vector) {
    draw_border()
}


// ============================================================
// Layer 3 — Back panel content
// ============================================================

// back_margin, back_content_w, spiral_margin imported from _data.typ

// Blurb container box with background color and 1cm padding around the text
// Content is scaled down if it would overflow the available back-panel height
#if has_blurb {
    let blurb_content = {
        set par(justify: true) if blurb_justify
        set par(leading: 1em * blurb_spacing)
        // Compact heading styles for a small blurb box — size and leading are hardcoded
        // independent of blurb_spacing, since headings rarely wrap and need tight leading
        show heading.where(level: 1): it => {
            set block(above: 2em, below: 1em)
            set text(size: 1.3em)
            set par(leading: 0.5em)
            it
        }
        show heading.where(level: 2): it => {
            set block(above: 2em, below: 1em)
            set text(size: 1.15em)
            set par(leading: 0.5em)
            it
        }
        align(blurb_alignment, text(
            font: font_blurb_family,
            size: fs_back_blurb * blurb_size,
            fill: color_blurb,
            blurb,
        ))
    }
    let blurb_max_h = back_content_h - blurb_padding * 2
    place(
        top + left,
        // Centered within the safe area, not the full face — spiral_margin is 0 for other bindings
        dx: back_x + (face_width - spiral_margin - blurb_width) / 2,
        dy: bleed + back_margin,
        rect(
            width: blurb_width,
            fill: color_blurb_bg,
            stroke: none,
            radius: 1.5mm,
            inset: blurb_padding,
            context {
                let avail_w = blurb_width - blurb_padding * 2
                let natural = measure(blurb_content, width: avail_w)
                if natural.height > blurb_max_h {
                    let ratio = blurb_max_h / natural.height
                    scale(x: ratio * 100%, y: ratio * 100%, reflow: true, blurb_content)
                } else {
                    blurb_content
                }
            },
        ),
    )
}

// ISBN barcode — position and size from printing-services cover_region_barcode
#if has_barcode {
    place(
        bottom + left,
        dx: barcode_x,
        dy: barcode_y * -1,
        image("barcode.svg", width: barcode_w, height: barcode_h),
    )
}

// ============================================================
// Layer 4 — Spine content
// ============================================================

#if has_spine and has_spine_text and fs_spine_title > 0mm {
    // Each spine item only when it has text, so an empty one leaves no stack spacing gap
    // pushing the other off-center
    let spine_items = (
        if spine_title != "" {
            text(
                dir: spine_title_dir,
                font: font_spine_title_family,
                size: fs_spine_title * spine_title_size_mod,
                fill: color_spine_title,
                weight: spine_title_weight,
                style: if spine_title_italic { "italic" } else { "normal" },
                number-type: "lining",
                spine_title,
            )
        },
        if spine_author != "" and fs_spine_author > 0mm {
            text(
                dir: spine_author_dir,
                font: font_spine_author_family,
                size: fs_spine_author * spine_author_size_mod,
                fill: color_spine_author,
                weight: spine_author_weight,
                style: if spine_author_italic { "italic" } else { "normal" },
                number-type: "lining",
                spine_author,
            )
        },
    ).filter(x => x != none)

    // Title rotated along spine (bottom-to-top reading direction).
    // place() anchors the unrotated bounding box top-left, so we subtract
    // half the unrotated dimensions to keep the visual center on the spine.
    // The title + author pair runs in the title's direction, so for RTL the title
    // comes first reading right-to-left (bottom-to-top once rotated).
    if spine_items.len() > 0 {
        place(
            top + left,
            dx: spine_x + spine_width * 0.5 - face_height * 0.4,
            dy: bleed + face_height * 0.5 - spine_width * 0.5,
            rotate(
                90deg,
                origin: center,
                box(
                    width: face_height * 0.8,
                    height: spine_width,
                    align(
                        center + horizon,
                        // Shrink title + author together as one unit if they overflow the spine length
                        shrink-to-width(
                            stack(dir: spine_dir, spacing: spine_width * 0.3, ..spine_items),
                        ),
                    ),
                ),
            ),
        )
    }
}

// Small icon at the bottom of the spine (when spine is wide enough for text)
#if has_spine_icon {
    let spine_icon_size = spine_width * 0.7
    let spine_icon_side_margin = (spine_width - spine_icon_size) / 2
    // Bottom margin is twice the side margin
    let spine_icon_bottom_margin = spine_icon_side_margin * 2
    place(
        top + left,
        dx: spine_x + spine_icon_side_margin,
        dy: bleed + face_height - spine_icon_size - spine_icon_bottom_margin,
        image("icon_spine.svg", width: spine_icon_size, height: spine_icon_size),
    )
}

// ============================================================
// Layer 5 — Front panel content
// ============================================================

// front_margin_x/_y, front_content_w, spiral_margin imported from _data.typ (the margins differ
// only when a border pushes the text inside it)

// Base font size — proportional to trim height, multiplied by per-title size modifier
#let fs_title_base = face_height * 0.05
#let fs_subtitle = face_height * 0.025 * subtitle_size
#let fs_author = face_height * 0.035 * author_size

// Each title line's text and styling, leaving out empty ones so they don't create stack spacing
// gaps
#let title_lines = (
    (txt: title1, family: font_title1_family, size: title1_size, weight: title1_weight,
        italic: title1_italic, tracking: title1_tracking, color: color_front_title1, dir: title1_dir),
    (txt: title2, family: font_title2_family, size: title2_size, weight: title2_weight,
        italic: title2_italic, tracking: title2_tracking, color: color_front_title2, dir: title2_dir),
    (txt: title3, family: font_title3_family, size: title3_size, weight: title3_weight,
        italic: title3_italic, tracking: title3_tracking, color: color_front_title3, dir: title3_dir),
).filter(line => line.txt != "")

// A title line's text at a size multiplier. Figures are always lining, so numbers sit on the
// line with capitals (1 & 2 PETER)
#let title_text(line, size_mod) = text(
    dir: line.dir,
    font: line.family,
    size: fs_title_base * size_mod,
    fill: line.color,
    weight: line.weight,
    style: if line.italic { "italic" } else { "normal" },
    tracking: line.tracking,
    number-type: "lining",
    line.txt,
)

// Render the title lines, each shrunk to fit if too wide and aligned outside the shrink so a
// scaled-down line (narrower than the box) still sits where it should. With
// title_shrink_together, the lines keep their sizes relative to each other: when one of the
// largest lines is too wide, every line and the gaps between them shrink by the same amount,
// and only then does any line still too wide shrink further on its own
#let title_lines_rendered = context {
    let together = if title_shrink_together and title_lines.len() > 0 {
        let largest = calc.max(..title_lines.map(line => line.size))
        let fits = title_lines.filter(line => line.size == largest).map(line => {
            let width = measure(title_text(line, line.size)).width
            if width > front_content_w { front_content_w / width } else { 1.0 }
        })
        calc.min(..fits)
    } else { 1.0 }
    stack(
        dir: ttb,
        spacing: face_height * title_spacing / 100 * together,
        ..title_lines.map(line => box(
            width: front_content_w,
            align(title_alignment, shrink-to-width(title_text(line, line.size * together))),
        )),
    )
}

// All subtitle lines in one container — shrink-to-width scales them all together uniformly
// text() wraps shrink-to-width so inner content inherits the scaled size (no explicit size inside)
#let subtitle_lines_rendered = text(
    font: font_subtitle_family,
    size: fs_subtitle,
    weight: subtitle_weight,
    style: if subtitle_italic { "italic" } else { "normal" },
    tracking: subtitle_tracking,
    number-type: "lining",
    fill: color_front_subtitle,
    box(
        width: front_content_w,
        // Aligned outside the shrink too, so a scaled-down block sits where its lines do
        align(subtitle_alignment, shrink-to-width(
            stack(
                dir: ttb,
                spacing: face_height * subtitle_spacing / 100,
                ..subtitle_lines.zip(subtitle_dirs).map(((line, line_dir)) => align(
                    subtitle_alignment, text(dir: line_dir, line),
                )),
            )
        )),
    ),
)

// Author styled text — single line, shrunk to fit width and aligned outside the shrink
#let author_rendered = box(
    width: front_content_w,
    align(author_alignment, shrink-to-width(
        text(
            dir: author_dir,
            font: font_author_family,
            size: fs_author,
            fill: color_front_author,
            weight: author_weight,
            style: if author_italic { "italic" } else { "normal" },
            tracking: author_tracking,
            number-type: "lining",
            author,
        ),
    )),
)

// Title group: stacked title lines
#let title_group = stack(
    dir: ttb,
    spacing: face_height * title_spacing / 100,
    title_lines_rendered,
)

// Icon stacked in a position box: centred, scaled by the user's size multiplier, a medallion
// larger than a bare icon (it has its disc round it), but never wider than the text column
#let icon_flow_size = calc.min(
    face_height * 0.225 * icon_size_mod * (if icon_medallion { 1.25 } else { 1 }), front_content_w)
#let icon_rendered = if has_icon {
    align(center, image("icon_main.svg", width: icon_flow_size, height: icon_flow_size))
}

// Check which elements belong to each position box
#let top_has_icon = has_icon and icon_position == "top"
#let top_has_title = title_position == "top"
#let top_has_subtitle = has_subtitle and subtitle_position == "top"
#let top_has_author = has_author and author_position == "top"
#let top_has_any = top_has_icon or top_has_title or top_has_subtitle or top_has_author

#let mid_has_icon = has_icon and icon_position == "middle"
#let mid_has_title = title_position == "middle"
#let mid_has_subtitle = has_subtitle and subtitle_position == "middle"
#let mid_has_author = has_author and author_position == "middle"
#let mid_has_any = mid_has_icon or mid_has_title or mid_has_subtitle or mid_has_author

#let bot_has_icon = has_icon and icon_position == "bottom"
#let bot_has_title = title_position == "bottom"
#let bot_has_subtitle = has_subtitle and subtitle_position == "bottom"
#let bot_has_author = has_author and author_position == "bottom"
#let bot_has_any = bot_has_icon or bot_has_title or bot_has_subtitle or bot_has_author

// Show an element in this layer's pass, or keep its space without drawing it (see below)
#let in_layer(is_shown, body) = if is_shown { body } else { hide(body) }

// Build a content group for a position box (order within box: icon | title | subtitle | author)
// Each element gets its own vertical margins inside the box. `layer` is "icon" or "text": only
// that kind of element is drawn, the other only takes up its space. The title is drawn at
// title_scale of its size (gaps included), staying aligned within the box when scaled down
#let make_pos_box(has_i, has_t, has_s, has_a, layer, title_scale: 1.0) = box(
    width: front_content_w,
    stack(
        dir: ttb,
        if has_i { v(face_height * icon_margin_top / 100) },
        if has_i { in_layer(layer == "icon", icon_rendered) },
        if has_i { v(face_height * icon_margin_bottom / 100) },
        if has_t { v(face_height * title_margin_top / 100) },
        if has_t {
            in_layer(layer == "text", if title_scale < 1.0 {
                align(title_alignment, scale(title_scale * 100%, reflow: true, title_group))
            } else { title_group })
        },
        if has_t { v(face_height * title_margin_bottom / 100) },
        if has_s { v(face_height * subtitle_margin_top / 100) },
        if has_s { in_layer(layer == "text", subtitle_lines_rendered) },
        if has_s { v(face_height * subtitle_margin_bottom / 100) },
        if has_a { v(face_height * author_margin_top / 100) },
        if has_a { in_layer(layer == "text", author_rendered) },
        if has_a { v(face_height * author_margin_bottom / 100) },
    ),
)

// Where the picture starts on the front, measured from the top of the face, when it's inset or
// covers only the lower part, so the top box has a band of its own above it (see Layer 2)
#let picture_top = if has_image and image_coverage in ("front_partial", "painted", "feature") {
    face_height / 3
} else { none }

// Place each non-empty position box on the front panel (within panel margin on all sides). The
// boxes are placed independently, so the middle one stays at the true centre of the panel even
// if that means meeting another box. They're placed twice with identical layout, first drawing
// only the icon, then only the text, so the icon always sits under the text wherever they meet.
// The top box ends above the picture: if it would reach into it, its title shrinks (never below
// a quarter of its size) until the box fits, measured the same way in both passes
#let place_pos_boxes(layer) = {
    if top_has_any {
        context {
            let top_box(title_scale) = make_pos_box(top_has_icon, top_has_title,
                top_has_subtitle, top_has_author, layer, title_scale: title_scale)
            let title_scale = 1.0
            if top_has_title and picture_top != none {
                let room = picture_top - front_margin_y
                let overflow = measure(top_box(1.0)).height - room
                let title_h = measure(title_group).height
                if overflow > 0mm and title_h > 0mm {
                    title_scale = calc.max(0.25, (title_h - overflow) / title_h)
                }
            }
            place(
                top + left,
                dx: front_x + front_margin_x + spiral_margin,
                dy: bleed + front_margin_y,
                top_box(title_scale),
            )
        }
    }
    if mid_has_any {
        place(
            horizon + left,
            dx: front_x + front_margin_x + spiral_margin,
            make_pos_box(mid_has_icon, mid_has_title, mid_has_subtitle, mid_has_author, layer),
        )
    }
    if bot_has_any {
        place(
            bottom + left,
            dx: front_x + front_margin_x + spiral_margin,
            dy: (bleed + front_margin_y) * -1,
            make_pos_box(bot_has_icon, bot_has_title, bot_has_subtitle, bot_has_author, layer),
        )
    }
}
#if top_has_icon or mid_has_icon or bot_has_icon {
    place_pos_boxes("icon")
}
#place_pos_boxes("text")


// ============================================================
// Layer 6 — Home-print margin (white rounded borders for home inkjet printers)
// ============================================================

#if home_print {
    // Render the back and front as two separate rounded cards, each with a white
    // border, so a home printer that can't reach the paper edge still prints
    // cleanly. One white matte covers the spread with two rounded windows punched
    // out — one per trim face, each inset by `home_margin` on all sides with
    // `home_corner`-rounded corners. Windows track the trim faces (not a spine-
    // centre split), so the bleed and spine become white gutter and every side —
    // including the inner/gutter edge — gets a real margin. A single matte (vs.
    // two abutting ones) avoids a hairline seam down the gutter.
    let m = home_margin
    let win_w = face_width - 2 * m
    let win_h = face_height - 2 * m
    let win_y = bleed + m
    let back_win = (bleed + m, win_y, win_w, win_h)
    let front_win = (total_width - bleed - face_width + m, win_y, win_w, win_h)
    home-print-matte(total_width, total_height, (back_win, front_win), home_corner)
}
