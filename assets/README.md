Upload transparent PNG sprite sheets here, with exactly these names:
  knight.png, ninja.png, brawler.png, enemy.png

Sheet layout: one animation per ROW, frames left to right, all frames the same size.
Row order used by default: 0 idle, 1 walk, 2 run, 3 jump, 4 attack, 5 block, 6 hurt, 7 dead.

After uploading, edit the CHARACTERS block at the top of game.js:
  fw / fh      = one frame's width and height in pixels
  row          = which row (starting at 0) holds that animation
  frames / fps = frame count in that row and playback speed
  scale        = size on screen. Adjust until the body matches the green hitbox (Hitboxes button).
  offsetY      = positive moves the sprite down if its feet float above the ground
  facing       = "left" if your art faces left by default
If a file is missing or misnamed, the colored placeholder is used instead.
