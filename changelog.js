// What's changed in Tally, newest first. Shown in ⋯ → Update log.
// With every update: add an entry at the top and bump the version
// (major.minor.patch: minor for new features, patch for fixes).
window.TALLY_CHANGELOG = [
  {
    version: '1.8.0',
    date: '2026-12-02',
    title: 'Void a day',
    changes: [
      'New “Void today?” card under your goals, for sick days, travel or holidays. Each of you checks your own box.',
      'When you’ve both checked it, today is voided for both of you: no points gained and none lost, and it won’t count toward a “missed 2 days in a row” penalty tomorrow.',
      'A voided day turns gray with a big VOID stamp, and shows as ⊘ in the week strip, the race and History.',
      'It only works on the current day. Either of you can uncheck to undo it until midnight; after that it’s locked.',
      'Checking the box sends the other person a notification, and the 8 pm reminder skips voided days.',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-01',
    title: 'Food is about food groups now',
    changes: [
      'Food is Complete when you check 4 of the 5 food groups (Fruit, Vegetables, Whole grains, Protein, Dairy). Tap the Food row to check them off.',
      'Macros are now optional. Log them only if you want to: hitting every macro target earns a ▲ exceed point, and skipping them never costs anything.',
      'You can change the number of groups needed, the groups themselves, or your macro targets in ⋯ → My goals → Food.',
      'Past days keep the rule they were logged with.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-01',
    title: 'Gentler food penalty',
    changes: [
      'Food no longer costs a point for missing your macro targets. It only costs −1 if you log nothing at all for Food 2 or more days in a row.',
      'Any single macro number or food-group checkbox counts as logging, whether or not you hit the targets. Meeting all your targets still earns the Food point.',
      'Days with nothing logged anywhere still never cost anything.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-01',
    title: 'Water penalty',
    changes: [
      'Water now has a penalty: −1 if you drink less than 75% of your water goal that day. It follows your own goal, so it moves if you change your target.',
      'Like the other penalties, it only counts once the day is over, and days with nothing logged never cost anything. It starts today; past days aren’t affected.',
      'Any number goal can now use a percent penalty: in ⋯ → My goals, set “−1 penalty” to “% of the goal”. Tap the ⓘ on Water to see your cutoff.',
    ],
  },
  {
    version: '1.4.1',
    date: '2026-12-01',
    title: 'Bigger lead-change party',
    changes: [
      'Taking the lead on the race map now gets the full show: a spinning golden sunburst, the new leader bouncing in, a crown dropping onto their head, a “NEW LEADER!” title, a little screen shake, confetti cannons and a burst of stars on the trail.',
      'On Today’s race strip, the new leader leaps and spins, the banner turns gold and shines, and confetti pops out.',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-01',
    title: 'Characters and the weekly race',
    changes: [
      'Make your own character in ⋯ → My character: pick a color, ears, face and hat (or tap 🎲 Surprise me), or use a photo instead.',
      'Weekly race at the bottom of Today: your characters run toward the finish as you earn points this week (Monday to Sunday). The finish line is a perfect week.',
      'Tap the race to open the race map: a new trail every Monday, themed by the real season. Winter brings snowy pines, spring meadows, summer beaches and fall forests.',
      'Characters run along the trail to catch up on new points, and taking the lead gets a crown, a banner and confetti.',
      'The race map also shows standings, points day by day, and how many weeks each of you has won.',
    ],
  },
  {
    version: '1.3.1',
    date: '2026-12-01',
    title: 'Cleaner goal cards',
    changes: [
      'Each goal now shows just its main target. Tap the ⓘ next to a goal’s name for the rest: exceed points, penalties, rest days and food targets.',
      'Done / not done goals now say “Incomplete” and switch to “Complete” when you check them off (or “Rest day” for a gym rest day).',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-01',
    title: 'Notifications',
    changes: [
      'Turn on notifications in ⋯ → Notifications (on iPhone, open Tally from your Home Screen first). Do it once on each phone or computer you use.',
      'Daily reminder at 8 pm if you haven’t logged anything yet or still have main goals left. You can change the time or turn it off in the same place.',
      'Bump: when you’re looking at the other person’s day, tap 👋 Bump to send them a nudge to log. Once an hour at most.',
      'Signing out of a device also stops its notifications.',
    ],
  },
  {
    version: '1.2.1',
    date: '2026-12-01',
    title: 'Food breakdown fix',
    changes: [
      'Food now always shows the breakdown, even if you’d already logged something today before the points update.',
      'Tap anywhere on the Food row to open or close calories, protein, sugar, fiber and the food-group checkboxes.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-01',
    title: 'Update log',
    changes: [
      'New ⋯ → Update log, so you can both see what’s changed. A dot on ⋯ means there’s something new.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-01',
    title: 'Points update',
    changes: [
      'Three kinds of points: regular points for each goal met, ★ perfect-day points, and ▲ exceed points for beating a stretch target (e.g. 8+ hours of sleep, 10k+ steps).',
      'A perfect day now earns 1★ instead of a bonus regular point.',
      'Penalties: −1 for landing at or below a floor (e.g. 5 hours of sleep or less, 5k steps or less). Between the floor and the goal costs nothing.',
      'Gym: skipping without a rest day is −1. Bible and Food: −1 for each missed day after the first one in a row.',
      'Penalties only count once the day is over, and days with nothing logged never cost anything.',
      'Gym rest days (2 a week by default): a rest day keeps your perfect day but doesn’t earn the gym point.',
      'Extras: tick “Extra” on a goal (like reading or stretching) to earn bonus points that never cost anything or affect a perfect day.',
      'Rewards and milestones can cost any mix of points, ★ and ▲.',
      'Shared rewards: each of you pays the full cost from your own points, so one person can’t carry the other.',
      'Food breakdown: tap Food to log calories, protein, sugar and fiber against your own targets, and check off food groups.',
      'All of these are adjustable in ⋯ → My goals. ⋯ → How points work explains the rules.',
    ],
  },
  {
    version: '1.0.1',
    date: '2026-12-01',
    title: 'Fix',
    changes: [
      'On computers, goal checkmarks now show up the moment you click them.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-01',
    title: 'Tally launches',
    changes: [
      'Daily goals for both of you: Sleep, Gym, Bible / time with God, Steps, Food and Water.',
      'Points for goals met, personal and shared rewards, milestones, and a history of the last 12 weeks.',
      'Separate logins; you can see each other’s days but only edit your own.',
    ],
  },
];
