# Albion Profit Finder

A Windows program that works out what earns silver in Albion Online right now. It combines the game's own data files (items, recipes, fees, bonuses) with live market prices, and ranks what you can do with the silver, weight and focus you have.

It only reads public data and never touches the game client.

## Download and start it

For Windows 10 and 11.

1. Download `Albion-Profit-Finder.zip` from the [latest release](https://github.com/boltyv2/albion-profit-finder/releases/latest).
2. Right-click the ZIP, choose **Properties**, tick **Unblock** and press **OK**. Without this, Windows warns about the program the first time.
3. Right-click the ZIP again, choose **Extract All**, and keep all the files together in one folder.
4. Install [Node.js](https://nodejs.org) 22 or newer if you don't have it. It is free, and the program tells you if it is missing.
5. Double-click **Albion Profit Finder.exe**. It opens in a window of its own and stops completely when you close it.

If Windows still says "Windows protected your PC": the program is not signed, so Windows does not know who made it. If you got it from this page, choose **More info** and then **Run anyway**. If your antivirus names an actual threat, do not run it, and report it under Issues.

**Updating:** the program shows a message at the top when a new version is out. Close it, extract the new ZIP to the same place and replace the files. Your settings are kept.

The first start downloads the game files: the first results show after about 10 seconds, and everything is ready after about a minute. After that it starts in a second or two.

Set your silver, carry weight, daily focus and premium in the top bar. `5m` and `800k` work too. Server, focus efficiency and your hideout are under **Settings**. The row of cities above each list switches a city off everywhere. Station fees are on the crafting, refining, food and transmuting pages, next to the place you craft in, and those pages share them.

## What it finds

| Page | What it looks for |
|---|---|
| Black Market flips | Equipment that is cheaper in a city than on the Black Market, also after enchanting it first |
| City trades | Price differences between cities, and cheap listings to relist in the same city |
| Enchanting | Equipment worth more after adding runes, souls or relics |
| Item prices | Every city side by side, 30 days of history, and the most traded items |
| Crafting, Refining, Food and potions | What to make, where, and what each focus point is worth |
| Transmuting | The cheapest chain of steps for resources, runes, souls and relics |
| Artefact melding | Every choice at the Artifact Foundry (tier, fragment and class), with the average value of the random artefact against the price of the fragments |
| Farming | Crops, herbs and animals, per plot and day |
| Labourers | Full journals that cost less than what comes back |

Click a line for a shopping list with the highest price to pay for each thing, and every cost and fee in the calculation.

## How the numbers are made

- **Fees:** 4% sales tax with premium, 8% without, plus 2.5% for each buy or sell order you place.
- **Not selling on the marketplace?** Untick **Count market taxes** on a page to leave the sale taxes out. The Black Market always takes them.
- **Your own prices:** double-click a price anywhere to use yours. One number can rest on several prices, and then all of them are listed. Your prices are purple and are used on every page until you remove them under **Item prices**. They are kept per game server.
- **Buying** uses the lowest listing. **Selling to buy orders** uses the highest buy order. **Selling by sell order** uses 1 silver under the lowest listing, but never more than the average sale price of the last week.
- **How many** is limited by your silver, your weight, your focus and a share of what is sold in a day (20% unless you change it).
- **The order book is checked** for the best 120 results on each page, materials included. Results that only work for an amount nobody is selling are cut down or removed. Farming and labourers are not checked this way. When the price service is too busy to answer within a few seconds, the results are shown marked **not checked**. The real profit is then often much lower. The list updates by itself once the check is done.
- **Crafted items count as Normal quality.** Better quality, journals filled while crafting and salvage are extra income that is not counted.
- **Melding** takes 50 fragments for an artefact of one class (one of 9 or 10) or 36 for any class (one of 28), and every artefact is equally likely. Artefacts without a known price count as zero. The number of melds stops where the artefacts that carry the profit have reached their share of the daily sales.
- **Return rates** are averages. City, specialty, focus and today's production bonuses are included.
- **Weight** counts the materials too when they are bought somewhere else than where you craft.

## Where you can craft

| Place | Crafting bonus | Refining bonus | Compared with the cities |
|---|---|---|---|
| City | 18%, and 15% more for its own items | 18%, and 40% more for its own resource | Always |
| Your hideout | From its power level, and more for the five item types of its zone | 15% in the black zone, 10% on an Avalon road and 10% more for that road's resource | Once you enter its zone in Settings |
| Your island | Only the 15% for its city's items | Only the 40% for its city's resource | When ticked in Settings |
| Arthur's, Merlyn's and Morgana's Rest | 18%, and 15% more for eight or nine item types | 15% | When ticked in Settings |

You can pick any of them under "Craft in", ticked or not. The Rests are not ticked from the start because they would fill the lists with trips through full-loot zones. A hideout and the Rests have no prices of their own in the data, so materials are priced in a city and the finished items are sold in one.

## Good to know

- Prices come from the [Albion Online Data Project](https://www.albion-online-data.com), where players share the markets they open. A price is only as fresh as the last player who looked, so **check the "Oldest price" column** and the price in the game before you spend a lot.
- Running their free data client while you play adds the markets you open, and they show up here on the next refresh.
- The Smuggler's Den is not in that data, so it is not here either.
- **Global discount factor** (Settings) scales transmuting fees and merchant prices. It cannot be fetched: 1.156 was the value on Americas on 23 November 2026. Check it once for your server, as described next to the setting.
- Trips to Caerleon and the Black Market cross full-loot zones. The profit does not include the risk of losing it all.

## For development

No dependencies and no build step for the program itself.

```
src/gamedata.js     downloads the game files and compiles them to data/game.json
src/api.js          price API client, with its rate limits (100 a minute, 300 in five minutes)
src/market.js       prices and sales history in flat arrays, cached in data/cache
src/pricing.js      the rules shared by every search
src/updates.js      looks for a newer version of the program on GitHub
src/own.js          the prices the player typed in, laid over the market's
src/places.js       cities, hideout, island and Rests, and the bonuses each one gives
src/depth.js        order-book check: the amount that earns the most
src/finders/        one file per way to earn; index.js filters, checks and sorts
src/server.js       web server on 127.0.0.1:8310, only answers its own page
public/             the page
launcher/           Launcher.cs, built with build.ps1 (C# 5, the compiler that comes with Windows)
data/               everything downloaded, and your settings; safe to delete, except that settings are lost
```

- `npm test` runs the formulas against published examples, compares the order-book check with trying every amount, and tests the server.
- `npm run gamedata` fetches the game files again. The program does this by itself when a newer version is out, checked once a week.
- `npm run dev` restarts on changes.
- `build.ps1` builds the .exe again after a change in `launcher/`.
- For a new version, raise `version` in `package.json` and tag the release with the same number (`1.2.0` is `v1.2`). The update message compares the two.
- If a patch changes the shape of the files, raise `FORMAT` in `src/gamedata.js` so old copies are rebuilt.
