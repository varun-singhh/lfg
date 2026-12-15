//! Tiny sparklines for the menu-bar menu: a smooth line over a soft fill, drawn into an RGBA buffer.
//! macOS shows a menu item's image at up to 18 pt tall, so these are drawn at 2x (36 px) for Retina.

pub const W: u32 = 220;
pub const H: u32 = 36;

/// An RGB colour.
pub type Rgb = (u8, u8, u8);

pub const BLUE: Rgb = (59, 130, 246);
pub const AMBER: Rgb = (217, 154, 11);
pub const RED: Rgb = (224, 69, 58);
pub const GREEN: Rgb = (22, 163, 74);

/// Draw `values` (any scale; `max` fixes the top, else the series' own peak) as a sparkline.
pub fn draw(values: &[f64], max: Option<f64>, color: Rgb) -> Vec<u8> {
    let (w, h) = (W as usize, H as usize);
    let mut px = vec![0u8; w * h * 4];
    let pad = 3.0;
    let peak = max.unwrap_or_else(|| values.iter().cloned().fold(0.0, f64::max)).max(1e-9);
    // A faint baseline, so an all-zero series still reads as "nothing" rather than "broken".
    for x in 0..w {
        blend(&mut px, w, x, h - 2, color, 0.18);
    }
    if values.is_empty() {
        return px;
    }
    let pts: Vec<(f64, f64)> = if values.len() == 1 {
        vec![(pad, 0.0), (w as f64 - pad, 0.0)]
            .into_iter()
            .map(|(x, _)| (x, y_of(values[0], peak, h, pad)))
            .collect()
    } else {
        values
            .iter()
            .enumerate()
            .map(|(i, v)| {
                let x = pad + (i as f64) * (w as f64 - 2.0 * pad) / ((values.len() - 1) as f64);
                (x, y_of(*v, peak, h, pad))
            })
            .collect()
    };
    // Fill under the curve, fading towards the bottom.
    for x in 0..w {
        let fx = x as f64 + 0.5;
        let Some(top) = sample(&pts, fx) else { continue };
        for y in (top.floor() as usize)..h {
            let depth = (y as f64 - top) / (h as f64 - top).max(1.0);
            blend(&mut px, w, x, y, color, 0.26 * (1.0 - depth).max(0.0));
        }
    }
    // The line, about 2 px wide, anti-aliased by distance.
    for x in 0..w {
        let fx = x as f64 + 0.5;
        let Some(cy) = sample(&pts, fx) else { continue };
        let slope = sample(&pts, fx + 1.0).map(|n| (n - cy).abs()).unwrap_or(0.0);
        let half = 1.1 + slope * 0.5;
        let lo = (cy - half - 1.0).floor().max(0.0) as usize;
        let hi = ((cy + half + 1.0).ceil() as usize).min(h - 1);
        for y in lo..=hi {
            let d = ((y as f64 + 0.5) - cy).abs();
            let a = (half + 0.5 - d).clamp(0.0, 1.0);
            if a > 0.0 {
                blend(&mut px, w, x, y, color, a);
            }
        }
    }
    // A dot on the latest value.
    if let Some(&(lx, ly)) = pts.last() {
        for y in 0..h {
            for x in 0..w {
                let d = ((x as f64 + 0.5 - lx).powi(2) + (y as f64 + 0.5 - ly).powi(2)).sqrt();
                let a = (3.4 - d).clamp(0.0, 1.0);
                if a > 0.0 {
                    blend(&mut px, w, x, y, color, a);
                }
            }
        }
    }
    px
}

fn y_of(v: f64, peak: f64, h: usize, pad: f64) -> f64 {
    let f = (v.max(0.0) / peak).min(1.0);
    (h as f64 - pad) - f * (h as f64 - 2.0 * pad)
}

/// The curve's y at x: straight segments eased with a smoothstep, enough for a 36 px line.
fn sample(pts: &[(f64, f64)], x: f64) -> Option<f64> {
    if pts.len() < 2 || x < pts[0].0 || x > pts[pts.len() - 1].0 {
        return None;
    }
    let i = pts.windows(2).position(|p| x >= p[0].0 && x <= p[1].0)?;
    let (a, b) = (pts[i], pts[i + 1]);
    let t = if b.0 > a.0 { (x - a.0) / (b.0 - a.0) } else { 0.0 };
    let s = t * t * (3.0 - 2.0 * t);
    Some(a.1 + (b.1 - a.1) * s)
}

fn blend(px: &mut [u8], w: usize, x: usize, y: usize, c: Rgb, a: f64) {
    let i = (y * w + x) * 4;
    let a = a.clamp(0.0, 1.0);
    let old_a = px[i + 3] as f64 / 255.0;
    let out_a = a + old_a * (1.0 - a);
    if out_a <= 0.0 {
        return;
    }
    for (k, c) in [c.0, c.1, c.2].into_iter().enumerate() {
        let old = px[i + k] as f64;
        px[i + k] = ((c as f64 * a + old * old_a * (1.0 - a)) / out_a).round() as u8;
    }
    px[i + 3] = (out_a * 255.0).round() as u8;
}

#[cfg(test)]
mod tests {
    #[test]
    fn draws_a_visible_line_and_writes_a_preview() {
        let mem: Vec<f64> = (0..60).map(|i| 0.55 + 0.25 * ((i as f64) / 9.0).sin() * (i as f64 / 60.0)).collect();
        let px = super::draw(&mem, Some(1.0), super::AMBER);
        assert_eq!(px.len(), (super::W * super::H * 4) as usize);
        assert!(px.chunks(4).filter(|p| p[3] > 200).count() > 150, "the line should be clearly visible");
        let usage = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 11.12, 0.0, 0.0, 0.0, 0.0, 0.0, 0.34, 19.13];
        let px2 = super::draw(&usage, None, super::BLUE);
        if let Ok(dir) = std::env::var("SPARK_PREVIEW") {
            std::fs::write(format!("{dir}/mem.rgba"), &px).unwrap();
            std::fs::write(format!("{dir}/usage.rgba"), &px2).unwrap();
        }
    }
}

/// A horizontal meter: `left` (0..=1) of the bar filled, like the battery level in Control Center.
pub fn meter(left: Option<f64>, color: Rgb) -> Vec<u8> {
    let (w, h) = (W as usize, H as usize);
    let mut px = vec![0u8; w * h * 4];
    let (top, bot, pad) = (h / 2 - 5, h / 2 + 5, 3usize);
    let fill = left.map(|f| pad + ((w - 2 * pad) as f64 * f.clamp(0.0, 1.0)).round() as usize);
    for y in top..bot {
        for x in pad..w - pad {
            let on = fill.is_some_and(|f| x < f);
            blend(&mut px, w, x, y, color, if on { 0.9 } else { 0.16 });
        }
    }
    px
}
