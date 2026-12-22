/**
 * The update log, opened from the main menu's What's new button, and a prompt
 * to refresh once a newer build of the site is live. Add an entry at the top
 * of `CHANGELOG` with each deploy that changes something players notice.
 */
import { BASE } from "./assetBase.ts";

export interface UpdateEntry {
  /** unique and newest first: the newest id is what "seen" remembers */
  id: string;
  date: string;
  title: string;
  items: string[];
}

export const CHANGELOG: readonly UpdateEntry[] = [
  {
    id: "2026-12-21p",
    date: "21 Dec 2026",
    title: "One collision pass in the game's order, and trigger timing",
    items: [
      "Pads, orbs, portals and slopes are now handled in a single pass in the game's own order (by column, then by the order objects were placed), instead of in separate groups.",
      "Blocks are resolved in the game's order on every step.",
      "A UFO breaks a breakable block from below instead of bumping it.",
      "The inner box that decides whether you are crushed no longer shrinks when you are mini.",
      "Orbs with Claim Touch fire alone and use up the click.",
      "Delayed spawn triggers fire on the right step; they used to be one step late.",
      "An end trigger no longer ends the level the moment you start running in reverse.",
      "Collision triggers use your icon's rotation and the rotation of collision blocks.",
      "Triggers with an Order value fire in that order.",
    ],
  },
  {
    id: "2026-12-21o",
    date: "21 Dec 2026",
    title: "Respawn, checkpoints and the end of a level",
    items: [
      "Respawn takes 1 second as in the game (it was 0.8), and at least 1.4 seconds after a new best.",
      "Practice auto-checkpoints are placed twice as often, matching the game, and on the ground only after a jump, a gravity flip or a pad.",
      "A level that starts in dual mode puts the second player exactly on the first.",
      "The level ends 300 units before the end divided by camera zoom, as in the game.",
      "Custom levels that carry a time stamp show their percentage by time.",
    ],
  },
  {
    id: "2026-12-21n",
    date: "21 Dec 2026",
    title: "Corridors under zoom",
    items: [
      "The ship, ball, UFO, wave, spider and swing corridor now scales with camera zoom and moves with Offset Camera Y, as in the game. At zoom 0.6 a ship's ceiling used to be 110 units too low.",
      "Teleporting skips the corridor floor as well as the ceiling for that step.",
      "Landing on the level floor now depends on the launch latch, not on falling speed.",
      "In dual mode, a ball or spider at the dual lines lands on them properly.",
    ],
  },
  {
    id: "2026-12-21m",
    date: "21 Dec 2026",
    title: "Spider and spikes",
    items: [
      "The spider's jump now checks saws as circles and tilted spikes as tilted boxes, so it no longer lands in a hazard whose corner only brushes its path.",
      "A spider orb no longer flips the other player in dual mode; the game flips only the one that touched it.",
      "In free mode the spider's jump reaches 3000 units, as in the game.",
    ],
  },
  {
    id: "2026-12-21l",
    date: "21 Dec 2026",
    title: "The level floor in free mode",
    items: [
      "With no corridor (free mode, or after a sideways section), any upside-down player that reaches the level floor dies, as in the game. Ship, UFO, swing, ball and wave used to survive it.",
      "Inside a corridor the level floor is no longer checked at all, so an upside-down spider whose corridor floor is the level floor lives.",
    ],
  },
  {
    id: "2026-12-21k",
    date: "21 Dec 2026",
    title: "Gamemode and size portals, and several orbs at once",
    items: [
      "Gamemode and size portals now act before blocks in the same step. As in the game, that step's blocks and spikes still see your old size until something moves you.",
      "Pressing while touching several orbs now runs them all, toggle orbs first; the first jump orb wins. The last one found used to take the press.",
      "On the step you enter a teleport portal, the blocks around the entrance are checked against you at the exit, as in the game.",
    ],
  },
  {
    id: "2026-12-21j",
    date: "21 Dec 2026",
    title: "Dual landings and player rotation",
    items: [
      "Fixed the second cube drifting when a dual portal activates during a landing.",
      "Improved cube spins after dashes, spider orbs and gravity flips, ball rolls through turns, and ship and UFO angles on ramps.",
    ],
  },
  {
    id: "2026-12-21i",
    date: "21 Dec 2026",
    title: "Portals, orbs and corridors",
    items: [
      "Fixed collisions when changing size or mode beside a block, and when teleporting through a wall.",
      "Overlapping orbs now activate switches first and use only one jump per press.",
      "Swing and spider corridors line up with their portals. Retrying clears the previous attempt's floor and ceiling checks.",
    ],
  },
  {
    id: "2026-12-21h",
    date: "21 Dec 2026",
    title: "Moving slopes",
    items: [
      "Slopes moved by a move trigger now behave as in the game: a slope sinking under you keeps you on it, a rising one throws you when it stops, and one moving faster than you is climbed instead of throwing you down.",
      "The cube and ball rotation is back in line after the last update: 97.7% and 94.1% of recorded frames within half a degree.",
    ],
  },
  {
    id: "2026-12-21g",
    date: "21 Dec 2026",
    title: "Speed constants and reversed slopes",
    items: [
      "Horizontal speed now uses the game's exact numbers and rounding. One recorded level (Deadlocked) lost a 0.3 unit sideways error it had.",
      "Running in reverse, a drop just behind the top of a slope now lands on the block edge instead of catching the slope, as in the game.",
    ],
  },
  {
    id: "2026-12-21f",
    date: "21 Dec 2026",
    title: "The icon's real rotation, and toggle orbs",
    items: [
      "The icon now turns exactly as in the game in every mode: the cube's spin and its settle on landing, the ball's roll, and the tilt of the ship, UFO, wave and swing. Checked against the rotation stored in real runs.",
      "Your hitbox turns with the icon against tilted spikes, tilted portals and tilted orbs in every mode, as in the game. It used to turn only for the ship and wave.",
      "In levels made before 2.2, a toggle orb now uses up the held click, so a normal orb next to it needs a new click.",
    ],
  },
  {
    id: "2026-12-21e",
    date: "21 Dec 2026",
    title: "Order of things within a step",
    items: [
      "Gravity, speed, mirror and dual portals now act before blocks and spikes in the same step, as in the game.",
      "An orb hit with the button already held fires in the step you touch it, before blocks, instead of one step later. If two are touched, the first one in the level fires.",
      "Stepping into a teleport portal skips the blocks and spikes at the entrance; spikes are checked at the exit.",
    ],
  },
  {
    id: "2026-12-21d",
    date: "21 Dec 2026",
    title: "Moving platforms and Rotate Gameplay",
    items: [
      "A platform that lifts you faster than 5 units a frame and then slows or ends now throws you upward at its speed (up to 20), as in the game. Dont Boost Y on the platform turns this off.",
      "A Rotate Gameplay trigger that turns you sideways now marks you as launched, so your speed is not capped straight after, unless the trigger says otherwise.",
      "Its Override Velocity option now only applies together with Edit Velocity.",
    ],
  },
  {
    id: "2026-12-21c",
    date: "21 Dec 2026",
    title: "Reverse and the spider",
    items: [
      "Levels with Reverse Sync on now mirror your way back about the reverse orb or pad, as in the game.",
      "A reverse orb or pad no longer throws you to the wrong place when you were already running backwards or sideways.",
      "The spider's jump now follows the game's own routine: it lands on slopes, looks ahead of itself when running in reverse, skips a block it could not fit beside, and looks for a block around a spike before landing in the spike.",
      "Slopes now read whether the button is held the way the game does, which changes how a UFO or swing that keeps holding lands on or bumps into a slope, and when a cube slides off the end of a downhill ramp.",
    ],
  },
  {
    id: "2026-12-21b",
    date: "21 Dec 2026",
    title: "More small rules from the game",
    items: [
      "Hitting a block head-first within a tenth of a second of a gravity flip stops you under it instead of killing you.",
      "Orbs and pads with Reverse set now turn you round.",
      "A UFO flap off a slope gets the slope's boost.",
      "Hazard boxes kill on an exactly touching edge, as in the game.",
      "The spider reaches a ceiling that starts up to 1 unit ahead of it, and one it is already up to 10 units into.",
      "In dual mode, hitting the edge within a fifth of a second of a gamemode portal no longer kills.",
    ],
  },
  {
    id: "2026-12-21a",
    date: "21 Dec 2026",
    title: "Block edges and passable blocks",
    items: [
      "Landing on a block edge now uses the game's own rule: you are lifted onto it only if your underside is within 10 units of the top (6 for ship, UFO and swing), now or one step earlier. The port used to lift you from much deeper, so you could step up small ledges and walls that should kill.",
      "The same rule applies to bumping a ceiling.",
      "Passable blocks now carry you when you land on top of them. They used to be removed completely.",
    ],
  },
  {
    id: "2026-12-20f",
    date: "20 Dec 2026",
    title: "Green gravity portal, spider pad and teleport orb",
    items: [
      "The green gravity portal now flips gravity. It used to do nothing.",
      "The spider pad now sends you across to the other surface. It used to do nothing.",
      "The teleport orb now teleports you to its target on a click. It used to do nothing.",
      "Gravity flips and ship, UFO, swing and wave portals take you off the ground, so a held button no longer jumps into the floor right after one.",
    ],
  },
  {
    id: "2026-12-20e",
    date: "20 Dec 2026",
    title: "Saws, the wave and orbs, checked against the game",
    items: [
      "Saws now use the game's own hit test, which is a little more forgiving from the side.",
      "The wave only dies on a block when its small inner box touches it, as in the game. The port used a box three times too big.",
      "An orb can be used once per attempt unless the level marks it multi-activate.",
      "The ball bumps its head on a ceiling instead of dying.",
      "UFO and swing land and bump with the same 6-unit allowance as the ship.",
      "In dual mode the ball and spider are held at the edge instead of dying, and a cube paired with a wave shares gravity flips.",
      "A dash orb placed with Flip X now dashes the right way.",
    ],
  },
  {
    id: "2026-12-20d",
    date: "20 Dec 2026",
    title: "More fixes checked against the game",
    items: [
      "The mini swing no longer goes faster than the normal one.",
      "Force blocks no longer push the wave.",
      "A ball flips on landing if you are still holding from another gamemode, and needs a new click after each flip.",
      "Ball, swing and spider need a new click after using an orb.",
      "The robot can jump just after running off an upside-down ledge, and its long jump ends when gravity flips.",
      "In dual mode the normal-gravity player gets the same short ledge jump as the upside-down one.",
      "A UFO click made while already rising fast is used up instead of saved for later.",
      "The spider falls at the same gravity at every speed.",
    ],
  },
  {
    id: "2026-12-20c",
    date: "20 Dec 2026",
    title: "Gravity dash orbs, red pads and launched ships",
    items: [
      "The gravity dash orb now flips gravity when the dash starts, as in the game. It used to flip when the dash ended.",
      "Red pads throw the ship, UFO and swing past their normal top speed.",
      "A ship thrown past its top speed now slows down the way the game does, held or not.",
      "Pads and orbs met on slopes now follow the game's own launch rule.",
    ],
  },
  {
    id: "2026-12-20b",
    date: "20 Dec 2026",
    title: "Pads on slopes and black orbs",
    items: [
      "A pad touched on the same moment you land on a slope now launches you, instead of leaving you stuck to the slope (Nine Circles 24%).",
      "Black orbs throw the ship, UFO and swing down past their normal top speed, as in the game.",
    ],
  },
  {
    id: "2026-12-20a",
    date: "20 Dec 2026",
    title: "Fairer leaderboard checks",
    items: [
      "Runs on levels with random triggers are now checked against the same patterns you played.",
      "A waiting best run is no longer replaced by a weaker one from another device.",
    ],
  },
  {
    id: "2026-12-19a",
    date: "19 Dec 2026",
    title: "Clearer gravity flips",
    items: [
      "Rapid gravity flips no longer stack bright lines over the course. Retrying or restoring a checkpoint clears the effect.",
    ],
  },
  {
    id: "2026-12-18e",
    date: "18 Dec 2026",
    title: "Opening camera",
    items: [
      "The camera follows delayed teleports in the starting block, including the jump from JARONA's menu into gameplay.",
    ],
  },
  {
    id: "2026-12-18d",
    date: "18 Dec 2026",
    title: "Online level fixes",
    items: [
      "Fixed early crashes into walls at teleport and dual starts, and effects firing too soon when reversing.",
      "Online and saved lists hide unsupported platformers. Your saved copies stay on this device.",
    ],
  },
  {
    id: "2026-12-18c",
    date: "18 Dec 2026",
    title: "Start position camera",
    items: [
      "Smart StartPos keeps the wave corridor in view when you switch starts or retry. Reset Camera also clears camera locks.",
    ],
  },
  {
    id: "2026-12-18b",
    date: "18 Dec 2026",
    title: "Hitboxes, controls and practice",
    items: [
      "Scaled saws, spikes and orbs now follow their size changes. Rotating portals turn their touch area too.",
      "Show Hitboxes tracks moving objects and both players in dual mode.",
      "Retries clear old gravity and surface contacts. Practice keeps your manual checkpoint and restores slope movement consistently.",
      "Pausing clears queued taps, and pressing a checkpoint button no longer interrupts a held jump.",
    ],
  },
  {
    id: "2026-12-18a",
    date: "18 Dec 2026",
    title: "Rendering and level loading",
    items: [
      "Glows stay visible when effects cover only some layers.",
      "Busy scenes use fewer draw calls, and levels can load backgrounds and particle textures together.",
    ],
  },
  {
    id: "2026-12-17d",
    date: "17 Dec 2026",
    title: "Less data while playing",
    items: [
      "Repeated searches and sounds now share downloads while loading. Switching screens also uses fewer update checks.",
    ],
  },
  {
    id: "2026-12-17c",
    date: "17 Dec 2026",
    title: "Online levels are back",
    items: [
      "Search, browse Featured and play new levels again. Saved Levels still works when the server is down.",
      "Repeat searches and song downloads use less data. New scores still wait for verification.",
    ],
  },
  {
    id: "2026-12-17b",
    date: "17 Dec 2026",
    title: "Play your saved levels",
    items: [
      "Open the Creator menu and tap Saved Levels to play levels stored on this device while online search is off.",
      "Main levels still work. New scores will wait for verification before appearing on the leaderboard.",
    ],
  },
  {
    id: "2026-12-17a",
    date: "17 Dec 2026",
    title: "Online levels are taking a break",
    items: [
      "Online levels are off for now while the servers are sorted out. The main levels, accounts and the leaderboard still work.",
      "The corner of the main menu now has GitHub and Ko-fi buttons. The Ko-fi one helps pay for the servers, if you want to keep them running.",
      "What's new is now the green button next to them, and opens inside the game.",
    ],
  },
  {
    id: "2026-12-16h",
    date: "16 Dec 2026",
    title: "Cubes on the leaderboard, and a rank for the hardest",
    items: [
      "Each player on the leaderboard now wears their own cube in their colours.",
      "The Global Rank on a profile now goes by the hardest level beaten first, then stars.",
    ],
  },
  {
    id: "2026-12-16g",
    date: "16 Dec 2026",
    title: "Player profiles and demon tiers on the leaderboard",
    items: [
      "Tap a player on the leaderboard to open their profile: their icons, stars, coins, demons and the levels they have beaten.",
      "The leaderboard has a find button: type a name to open that player's profile.",
      "Players whose hardest level is the same difficulty are now ranked by its Demon Ladder tier, the data the Demons In Between mod uses, and the tier is shown beside the level.",
    ],
  },
  {
    id: "2026-12-16f",
    date: "16 Dec 2026",
    title: "The spider has its floor and ceiling",
    items: [
      "Spider parts now draw the floor and the ceiling around the spider, as the game does, so levels built against them no longer show gaps at the top and bottom.",
    ],
  },
  {
    id: "2026-12-16e",
    date: "16 Dec 2026",
    title: "Golden Best, and saves that carry everything",
    items: [
      "Giga-Hack has a Golden Best option, on by default: the percentage turns gold while your run is past your best.",
      "An account Save now keeps your icons, settings, keybinds, Giga-Hack options and chosen songs as well as your progress, and a Load brings them to the device you are on.",
    ],
  },
  {
    id: "2026-12-16d",
    date: "16 Dec 2026",
    title: "Particle objects show their particles",
    items: [
      "The bubble and fire particle objects now show their particles in the object's own colours, instead of the editor's \"P\" box.",
      "The jukebox button is gone from the pause screen.",
    ],
  },
  {
    id: "2026-12-16c",
    date: "16 Dec 2026",
    title: "Glowing particles fade like the game's",
    items: [
      "Glowing particles now have softer edges, and they dim faster while fading in or out and when their group fades, as in the game.",
    ],
  },
  {
    id: "2026-12-16b",
    date: "16 Dec 2026",
    title: "Gradients keep their HSV",
    items: [
      "A gradient trigger's colours now go through its own HSV shift. Levels that dim a full-screen gradient this way no longer get a bright wash over the whole screen.",
    ],
  },
  {
    id: "2026-12-16a",
    date: "16 Dec 2026",
    title: "Colour pulses no longer pile up",
    items: [
      "When several pulses hit the same colour channel, the newest one decides the colour by itself, as in the game. Flashes that are followed by a fade to black now cut off instead of lingering.",
    ],
  },
  {
    id: "2026-12-15n",
    date: "15 Dec 2026",
    title: "Glows and flashes at the game's brightness",
    items: [
      "Objects with blending add light the way the game does, so glows and hazes are no longer about twice too bright.",
      "A pulse on a group now passes through each object's own HSV shift, so darkened objects stay dark while their group flashes.",
    ],
  },
  {
    id: "2026-12-15m",
    date: "15 Dec 2026",
    title: "Particle objects take their colour and size",
    items: [
      "Custom particle effects set to use their object's colour no longer start out white, and follow the object's HSV shift.",
      "Particle effects on an object stretched in one direction are stretched the same way.",
    ],
  },
  {
    id: "2026-12-15l",
    date: "15 Dec 2026",
    title: "Particles follow their portals",
    items: [
      "Portals, orbs and pads a level has hidden or faded out no longer leave square particles floating in the air (GRIEF had many).",
      "Their particles now move with the object when a trigger moves it, and shrink or grow with its size.",
      "The BG Effect On and Off triggers were the wrong way round: levels that turn the flying sparkles off now have none.",
    ],
  },
  {
    id: "2026-12-15k",
    date: "15 Dec 2026",
    title: "Upside-down spikes and oversized details fixed",
    items: [
      "Small colour spikes and about 95 other objects no longer draw their colour layer upside down, mirrored or at the wrong size (Bloodbath's ending, Dash's cave edges and lightning).",
      "Objects a creator mirrored with a negative scale now have working hitboxes, and mirrored slopes slope the right way.",
    ],
  },
  {
    id: "2026-12-15j",
    date: "15 Dec 2026",
    title: "Faster online levels",
    items: [
      "A level you have played before opens straight from your device, unless its creator has updated it.",
      "Songs and sounds of online levels are kept on your device after the first download.",
      "Level and song downloads are quicker for everyone when many people are playing.",
    ],
  },
  {
    id: "2026-12-15i",
    date: "15 Dec 2026",
    title: "Smoother heavy levels, search cursor",
    items: [
      "Levels full of rotating and scaling objects draw faster: objects off screen are skipped earlier.",
      "The search box cursor follows the arrow keys.",
      "The game's creator wears a crown on the leaderboards.",
    ],
  },
  {
    id: "2026-12-15h",
    date: "15 Dec 2026",
    title: "Faster heavy levels",
    items: [
      "Levels with thousands of objects following a target run about four times as fast in those sections.",
    ],
  },
  {
    id: "2026-12-15g",
    date: "15 Dec 2026",
    title: "Song names",
    items: [
      "An online level that uses several songs lists each one by name and artist in the song picker, not by its id.",
    ],
  },
  {
    id: "2026-12-15f",
    date: "15 Dec 2026",
    title: "A loading screen",
    items: [
      "The game opens on a Geometry Web loading screen with a new backdrop each visit, a progress bar and a tip that changes each visit.",
      "Many more loading tips, and a red mark on the account button until you have opened it once.",
      "The opening screen stays long enough to read. Moving between screens shows a small ring; an online level's download fills a ring around its play button, and a failed download says so on a dark plate.",
    ],
  },
  {
    id: "2026-12-15e",
    date: "15 Dec 2026",
    title: "GD Randomizer and other trigger-built levels",
    items: [
      "GD Randomizer now builds its stage: random level parts arrive under you, with the right gamemode, speed, colours and ground.",
      "Spawn remaps work the way the game does them, so levels that reuse one set of triggers for many groups behave correctly.",
      "Screen-pinned menus hide what they should, and text objects use their saved size and letter spacing.",
      "Collision blocks follow the groups that move them.",
      "Songs started by a level's triggers are fetched ahead of time and join in step. Older Newgrounds songs download again.",
    ],
  },
  {
    id: "2026-12-15d",
    date: "15 Dec 2026",
    title: "Jukebox: every song and sound in a level",
    items: [
      "A level that uses several songs or sound effects now opens Jukebox on a list of all of them. Pick one to change it, and use the arrow to go back.",
      "Sound effects can be swapped for a file of your own too.",
      "The Jukebox button is a proper record now, and the popup no longer freezes while the song list loads.",
    ],
  },
  {
    id: "2026-12-15c",
    date: "15 Dec 2026",
    title: "Jukebox is here",
    items: [
      "Jukebox, like the Geode mod: click the disc on the corner of an online level's song panel (or on the pause menu) to swap the level's song.",
      "It lists Song File Hub's songs for that song ID. Download one and it plays in the original's place; tick the original to switch back.",
      "The plus button adds an audio file from your own device, with an optional start offset. Songs are kept in your browser.",
      "Dense levels draw faster, with nothing on screen changed.",
    ],
  },
  {
    id: "2026-12-15b",
    date: "15 Dec 2026",
    title: "Size, opacity and colour for each status",
    items: [
      "Every status field in Giga-Hack now also has its own Scale, Opacity and Colour inside it, next to Position.",
      "Levels with many toggled or moving groups run faster, with nothing on screen changed.",
    ],
  },
  {
    id: "2026-12-15a",
    date: "15 Dec 2026",
    title: "Put each status where you want it",
    items: [
      "Every status field in Giga-Hack has its own Position inside it (click the corner of the field): top-left, top-right, bottom-left or bottom-right, or Default to follow Show Status.",
      "Cheat Indicator has a Dot Only option: a small green or red dot instead of the words.",
    ],
  },
  {
    id: "2026-12-14i",
    date: "14 Dec 2026",
    title: "Custom Wave Trail only changes colours",
    items: [
      "Custom Wave Trail now leaves the trail exactly as the game draws it and only recolours it: pick a Primary and a Secondary colour inside the option.",
      "Solid Wave Trail is the one that makes the trail a single flat colour.",
      "Show Hitboxes Trail looks like the game's own: thin yellow outlines of your hitbox, with a small yellow square on the frame you clicked.",
    ],
  },
  {
    id: "2026-12-14h",
    date: "14 Dec 2026",
    title: "Cleaner wave trail and hitbox trail",
    items: [
      "A solid wave trail is one flat colour: no core and no second fading trail laid over it.",
      "Giga-Hack keeps every setting inside its option: the wave trail's colours are inside Custom Wave Trail, and the speed is inside Speedhack (click the corner of an option to open it).",
    ],
  },
  {
    id: "2026-12-14g",
    date: "14 Dec 2026",
    title: "Pick your wave trail colour",
    items: [
      "Giga-Hack (Tab, also while paused) has Custom Wave Trail Colour under Cosmetic: turn it on and pick any colour for the wave's trail.",
      "Noclip no longer freezes you in mid-air when you fly off the top of a level.",
    ],
  },
  {
    id: "2026-12-14f",
    date: "14 Dec 2026",
    title: "Wave trail, blue orbs and the spider's ceiling",
    items: [
      "The wave's trail no longer throws a spike out of every turn: each stretch is drawn on its own, the way the game draws it.",
      "A UFO that clicks and holds a blue or green orb keeps going the way the orb sent it instead of turning back until you click again.",
      "The spider's ceiling is where the game puts it, one block higher than before. Levels that guard the ceiling with a spike (B at 84%) kill you there again instead of letting you run along it.",
    ],
  },
  {
    id: "2026-12-14e",
    date: "14 Dec 2026",
    title: "Faster on big levels",
    items: [
      "Objects above and below the screen are no longer drawn. In tall levels that was most of the work of every frame: heavy levels run about a third to two thirds faster on a slow machine.",
      "Levels with a lot of moving blocks no longer slow the game's physics down (the stutters in Grief's first part).",
    ],
  },
  {
    id: "2026-12-14d",
    date: "14 Dec 2026",
    title: "Slopes, dashes, spider orbs and a real leaderboard",
    items: [
      "Slopes are drawn the way the game draws them: the fills meet their outlines and the stray boxes and crossing lines at slope peaks are gone (the Fingerdash wave part, and every level that uses those pieces).",
      "A dash orb held into a gamemode portal keeps dashing in the new mode, and an S block ends the dash and your hold with it, so the wave no longer shoots up and dies after a dash.",
      "A spider can no longer teleport straight through spikes: a spike between it and the surface it is jumping to stops it there, as in the game.",
      "The spider can click an orb again right after using one: an orb you have already used no longer swallows your next click, and holding through a black orb keeps your hold.",
      "Start positions work in normal mode on copies whose start positions are all switched off: Q and E step through every one in the level.",
      "The leaderboard is now a proper game screen in the online menu, and can be ordered by stars, by demons or by the hardest level beaten.",
      "Saved Levels rows are laid out like the game's: coins under the stars, your best percentage beside the name, and the orb count.",
      "Move triggers locked to the player no longer also add their own offset on the locked axis, and spawn triggers no longer fire late after a long frame.",
      "A wave sliding along a slope inside D blocks no longer dies where the slope meets the flat block after it (the dark funnel at 28% in Shiver).",
      "A red orb launches a swing, ship or UFO at its full strength: the launch is no longer cut to the mode's top speed the moment it starts.",
      "When a level lets go of a held camera, the view now swings back to the player the way the game's does instead of trailing far behind for a second or two (very visible in Dash after the rotating ball, the ship and near the end).",
      "The UFO tilts the way the game's does: gently against its climb or fall, instead of leaning like a ship.",
      "The practice-mode hitbox trail is cleared when you respawn.",
    ],
  },
  {
    id: "2026-12-14c",
    date: "14 Dec 2026",
    title: "More animated decoration",
    items: [
      "About 80 more kinds of animated decoration now actually animate: drips, lightning, the 2.2 animated pieces and pixel-art creatures that used to sit on a single frame.",
    ],
  },
  {
    id: "2026-12-14b",
    date: "14 Dec 2026",
    title: "Materials, pickup particles and on-screen animations",
    items: [
      "Levels that react differently depending on what you land on (block materials) now tell the surfaces apart.",
      "Collectible items that have their own particle effect now burst with it instead of the standard puff.",
      "Animated objects and particles set to animate only while on screen now ignore triggers that fire while they are out of view.",
    ],
  },
  {
    id: "2026-12-14a",
    date: "14 Dec 2026",
    title: "Sound effect pitch",
    items: [
      "Sound effects that a level plays higher or lower than normal are now pitched that way, and still last as long as they should.",
    ],
  },
  {
    id: "2026-12-13e",
    date: "13 Dec 2026",
    title: "Extended collision and random starts",
    items: [
      "Objects stretched to a huge size now only register a touch near their middle, unless the level's creator switched on Extended Collision for them. This is how the game behaves, and some levels rely on it.",
      "Animated decorations set to Randomize Start no longer all move in step.",
    ],
  },
  {
    id: "2026-12-13d",
    date: "13 Dec 2026",
    title: "Gradient shapes",
    items: [
      "Gradients set to vertex mode are now drawn as the four-cornered shape their creator placed, instead of a plain rectangle.",
      "A single-colour object set to use its colour as Base now answers Main Only and Detail Only pulses that way.",
    ],
  },
  {
    id: "2026-12-13c",
    date: "13 Dec 2026",
    title: "Keyframe animations",
    items: [
      "Objects animated along keyframes now turn the way the game turns them: the short way round unless told otherwise, with each keyframe's own direction and extra spins.",
      "Paths timed evenly or by distance, and paths with reference-only points, now move at the game's pace, with one easing over the whole stretch.",
      "Closed loops come back to their starting point, and only the curved part of a path is curved.",
      "A keyframe can now set off its own group of triggers when the object reaches it.",
      "Animated decorations set to show a single frame now hold that frame, and ones given an animation offset start that many frames ahead.",
    ],
  },
  {
    id: "2026-12-13b",
    date: "13 Dec 2026",
    title: "Level endings and moving pivots",
    items: [
      "Finishing a level at the end wall now throws its light rays back across the screen in a fan, as in the game, instead of a full circle.",
      "Levels that finish with an End trigger fly your icon to the trigger's spot with a spin and a burst, and honour its No Effects, No SFX and Instant options.",
      "Objects that spin or grow around a centre which is itself moving now follow that centre.",
      "Rotations, scales and moves that run at the same moment are applied in the game's order.",
    ],
  },
  {
    id: "2026-12-13a",
    date: "13 Dec 2026",
    title: "Scale trigger options, instant camera",
    items: [
      "Scale triggers with Relative Rotation stretch along the centre object's own direction, so turned structures grow the right way.",
      "Scale triggers with Relative Scale and Only Move behave as in the game.",
      "Teleports set to Instant Camera put the view on you at once instead of sliding over.",
      "Objects set to follow your rotation now turn with your icon.",
    ],
  },
  {
    id: "2026-12-12b",
    date: "12 Dec 2026",
    title: "Aiming and homing objects",
    items: [
      "Move triggers in direction mode now work: objects fly the set distance toward their target instead of staying put.",
      "Rotate triggers in aim and follow mode now work: things that should point at you, or at another object, turn to face it.",
      "The dynamic versions of both keep tracking a moving target, and silent moves land at once.",
      "Orbs send out a thin white ring the moment you touch them, as in the game.",
      "Orbs, pads and portals marked No Particles in the editor no longer sparkle, and orbs marked No Effects give no ring.",
    ],
  },
  {
    id: "2026-12-12a",
    date: "12 Dec 2026",
    title: "Spawn teleports and noclip wave",
    items: [
      "Levels that teleport you the moment you spawn start with the camera on you. Short teleports used to leave it on the ground, chasing you up.",
      "With noclip on, the wave slides along blocks instead of falling through them, so D-block floors and ceilings further on still catch it.",
    ],
  },
  {
    id: "2026-12-11d",
    date: "11 Dec 2026",
    title: "Warped decorations, spider streak, Escape",
    items: [
      "Decorations bent with the editor's warp tool are drawn bent. They used to be drawn as plain rectangles, which covered levels like Skeletal Shenanigans in big black slabs.",
      "The spider leaves its streak when it teleports, as in the game.",
      "Pressing Escape on the pause menu leaves the level instead of resuming it.",
    ],
  },
  {
    id: "2026-12-11c",
    date: "11 Dec 2026",
    title: "Wave hitbox and orb clicks",
    items: [
      "The wave's hitbox is its real size (a third of a block). It used to be smaller, so a wave sliding along a floor could slip through a spike standing on it.",
      "Ship, UFO, wave and swing only take an orb when you click while touching it, as in the game. Holding no longer uses it up for nothing, so a wave held into a cube portal with an orb inside (Childlike) jumps off the orb as a cube.",
      "Spiked slopes (Cataclysm's wave) are drawn once, along the slope, instead of twice at two angles.",
    ],
  },
  {
    id: "2026-12-11b",
    date: "11 Dec 2026",
    title: "Fixes from your reports",
    items: [
      "D blocks work for the mini wave: it slides along D-blocked floors and ceilings at every speed instead of dying (Childlike, Shiver).",
      "A click during the death no longer carries into the next attempt as a held jump, so you don't die again at the start and orbs take your first click.",
      "The spider's hitbox against spikes is its real size, so a spider sent off a pad no longer dies on a spike just behind it (B).",
      "The camera can go as high as the game lets it, so levels built high up, like B, follow your jumps.",
      "A level that teleports you on its first frame starts with the camera on you.",
      "Day N Nite and other levels whose data ends in a stray space load again.",
      "The wave trail's corners are joined: no more cut on the diagonals when you change direction.",
      "The CPS counter turns green while you hold the button; pick another colour under the CPS Counter in Giga-Hack.",
      "This update log, with a refresh prompt when a new version is out.",
    ],
  },
  {
    id: "2026-12-10",
    date: "10 Dec 2026",
    title: "Triggers, duals and icons",
    items: [
      "The wave trail is as wide as the game draws it and pulses with the music.",
      "In a dual, gravity pads and gravity orbs flip the partner too.",
      "Nested rotate triggers keep chains and cranes in one piece.",
      "Text and counter objects sit where the game puts them.",
      "D, J, H and F blocks keep working for one step after you leave them.",
      "A dual's floor and ceiling follow the game's rule.",
      "Keyframe animations turn and scale groups correctly.",
      "The colour page shows all eight icons, glow options and the game's colour buttons.",
      "A level's spawn group starts you on its object.",
      "Huge levels load and run much faster.",
      "Fullscreen moved to F11.",
      "Many fixes to SFX, song, colour, shader and item triggers.",
    ],
  },
];

const SEEN_KEY = "gd-web-updates-seen";

/** the build this page is running, stamped by the Vite config (`"dev"` on the dev server) */
declare const __BUILD_ID__: string;
const BUILD: string = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";

/** true while the newest entry has not been opened in this browser */
export function hasUnseen(seen: string | null, log: readonly UpdateEntry[] = CHANGELOG): boolean {
  return log.length > 0 && seen !== log[0].id;
}

/** a newer build is live when the server's id is known and differs from ours */
export function isNewerBuild(ours: string, live: string | undefined): boolean {
  return ours !== "dev" && !!live && live !== ours;
}

function readSeen(): string | null {
  try { return localStorage.getItem(SEEN_KEY); } catch { return null; }
}
export function unseenUpdates(): boolean {
  return hasUnseen(readSeen()) || newerLive;
}
export function markUpdatesSeen() {
  if (CHANGELOG.length) writeSeen(CHANGELOG[0].id);
}
function writeSeen(id: string) {
  try { localStorage.setItem(SEEN_KEY, id); } catch { /* private mode: the badge just comes back */ }
}

const CHECK_MS = 120_000;
const CHECK_KEY = "gd-web-update-check";
let checking = false;
let mounted = false;
let refreshBar: HTMLDivElement | null = null;
let visible = true;
let newerLive = false;

const pill: Partial<CSSStyleDeclaration> = {
  padding: "3px 10px", borderRadius: "10px", background: "rgba(0,0,0,.55)",
  color: "#fff", font: "600 12px/1.3 system-ui, sans-serif", border: "0", cursor: "pointer",
};

export function mountUpdates(show: boolean) {
  if (mounted) return;
  mounted = true;
  visible = show;
  if (BUILD !== "dev") {
    void checkForUpdate();
    setInterval(() => void checkForUpdate(), CHECK_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) void checkForUpdate(); });
  }
}

/** shown on menus and the pause screen, hidden while a level is being played */
export function showUpdates(v: boolean) {
  visible = v;
  render();
}

function render() {
  if (refreshBar) refreshBar.style.display = visible && newerLive ? "flex" : "none";
}

async function checkForUpdate() {
  if (newerLive || checking || document.hidden) return;
  try {
    const last = JSON.parse(localStorage.getItem(CHECK_KEY) ?? "null");
    if (last?.build === BUILD && Date.now() - last.at < CHECK_MS && last.at <= Date.now()) return;
  } catch {}
  checking = true;
  try {
    const r = await fetch(`${BASE}version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const live = (await r.json() as { build?: string }).build;
    if (live === BUILD) {
      try { localStorage.setItem(CHECK_KEY, JSON.stringify({ build: BUILD, at: Date.now() })); } catch {}
    }
    if (!isNewerBuild(BUILD, live)) return;
    newerLive = true;
    showRefreshBar();
    render();
  } catch { /* offline: try again later */ }
  finally { checking = false; }
}

function showRefreshBar() {
  if (refreshBar) return;
  const bar = document.createElement("div");
  Object.assign(bar.style, {
    position: "fixed", top: "8px", left: "50%", transform: "translateX(-50%)", zIndex: "6",
    display: "none", alignItems: "center", gap: "10px", padding: "6px 8px 6px 14px",
    borderRadius: "12px", background: "rgba(0,0,0,.75)", color: "#fff",
    font: "600 13px/1.3 system-ui, sans-serif", boxShadow: "0 2px 10px rgba(0,0,0,.4)",
  } satisfies Partial<CSSStyleDeclaration>);
  const text = document.createElement("span");
  text.textContent = "A new version is out.";
  const go = document.createElement("button");
  go.type = "button";
  go.tabIndex = -1;
  go.textContent = "Refresh";
  Object.assign(go.style, pill, { background: "#3fbf3f", padding: "4px 12px" });
  go.addEventListener("pointerdown", (e) => e.stopPropagation());
  go.addEventListener("click", (e) => { e.stopPropagation(); location.reload(); });
  bar.append(text, go);
  bar.addEventListener("pointerdown", (e) => e.stopPropagation());
  document.body.appendChild(bar);
  refreshBar = bar;
}

