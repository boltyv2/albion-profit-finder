# Albion Profit Finder

A Windows program that works out what earns silver in Albion Online right now. It combines the game's own data files (items, recipes, fees, bonuses) with live market prices, and ranks what you can do with the silver, weight and focus you have.

It works with public data and never changes anything in the game. If you want, it also reads along with what the game sends to your PC while you play.

## Download and start it

For Windows 10 and 11.

1. Download `Albion-Profit-Finder.zip` from the [latest release](https://github.com/boltyv2/albion-profit-finder/releases/latest).
2. Right-click the ZIP, choose **Properties**, tick **Unblock** and press **OK**. Without this, Windows warns about the program the first time.
3. Right-click the ZIP again, choose **Extract All**, and keep all the files together in one folder.
4. Install [Node.js](https://nodejs.org) 22 or newer if you don't have it. It is free, and the program tells you if it is missing.
5. Double-click **Albion Profit Finder.exe**. It opens in a window of its own and stops completely when you close it.

If Windows still says "Windows protected your PC": the program is not signed, so Windows does not know who made it. If you got it from this page, choose **More info** and then **Run anyway**. If your antivirus names an actual threat, do not run it, and report it under Issues.

**Updating:** the program shows a message at the top when a new version is out. Close it, extract the new ZIP to the same place and replace the files. Your settings are kept. If you extract it somewhere else, the program offers to bring back your settings, log, alerts and own prices the first time it starts there.

The first start downloads the game files: the first results show after about 10 seconds, and everything is ready after about a minute. After that it starts in a second or two.

Set your silver, carry weight, daily focus and premium in the top bar. `5m` and `800k` work too. The server is under **Settings**. Your levels on the Destiny Board go on the page **Crafting specs**, and your islands and hideouts on **Islands and hideouts**. The row of cities above each list switches a city off everywhere. The line under the filters says what the limits are set to, such as the station fee, how old a price may be and how many trips you lose. **Change** opens them. Station fees are shared by the crafting, refining, food and transmuting pages.

**Tips and recommendations:** the link in the bottom left corner of the program opens a form here on GitHub. Tips from others are under [Issues with the label tips](https://github.com/boltyv2/albion-profit-finder/issues?q=is%3Aissue+label%3Atips). You need a free GitHub account to write one.

## What it finds

| Page | What it looks for |
|---|---|
| Today's plan | One route for your silver, focus and carry weight: what to buy, make and sell at every stop, and which prices to look at first |
| Black Market flips | Equipment that is cheaper in a city than on the Black Market, also after enchanting it first |
| City trades | Price differences between cities, and cheap listings to relist in the same city |
| Enchanting | Equipment worth more after adding runes, souls or relics |
| Trip planner | Which cities to visit with a full mount, what to buy in each and where on the way to sell it |
| Item prices | Every city side by side, 30 days of history, and the most traded items |
| Crafting, Refining, Food and potions | What to make, where, and what each focus point is worth |
| Manual crafting | One craft or refine you set up yourself, with your own place, amounts and prices |
| Transmuting | The cheapest chain of steps for resources, runes, souls and relics |
| Artefact melding | Every choice at the Artifact Foundry (tier, fragment and class), with the average value of the random artefact against the price of the fragments |
| Gathering | What a full load of each resource is worth, with the journals it fills |
| Farming | Crops, herbs and animals, and what to put on every plot of your islands |
| Labourers | Full journals that cost less than what comes back, and which to give each of your labourers |
| Islands and hideouts | Every island and hideout you have, with its level, plots, station fee, and which kinds of labourers live there |
| Which spec next | How much more your focus earns once a spec is higher, what the fame for it costs, and when that is paid back |
| Profit log | What you did, what the program said it would earn and what it did, and how much of that you usually get |
| Price alerts | A message when an item is cheap or dear enough, or when a page finds something good |

The **Overview** starts with the best deal of the moment and compares it with the best of every other way to earn. Click a line anywhere for a shopping list with the highest price to pay for each thing, where the silver of a sale goes, and every cost and fee in the calculation. **Never show this item** in there leaves an item out of every list. You can bring it back under **Settings**.

## How the numbers are made

- **Fresh prices first:** results that rest on a price of more than 3 hours old come under a line of their own, **Look at these in the game first**, and never at the top of the overview. They are not green, because the price may be gone. When the same item can be done in two ways, the one with fresh prices is shown unless the other promises more than twice as much. A cheap ingredient that hardly changes the profit does not make a result old.
- **Black Market buyers** are only counted when they were seen in the last 3 hours, on every page. You can change that under the filters or in **Settings**.
- **Per hour** divides the profit by the rough time a deal takes: 10 minutes for a ride, 15 for one to or from a full-loot zone, and 5 for buying, making and selling one kind of thing. Fill in your own times under **Settings**.
- **Can lose** is how many of the trips through full-loot zones may end with losing everything before a deal stops paying. Your gear and mount are not in it.
- **Falling prices:** a warning when the last two days with sales were at least 10% cheaper than the days before in the same week.
- **Fees:** 4% sales tax with premium, 8% without, plus 2.5% for each buy or sell order you place.
- **Not selling on the marketplace?** Untick **Count market taxes** on a page to leave the sale taxes out. The Black Market always takes them.
- **Your own prices:** double-click a price anywhere to use yours. One number can rest on several prices, and then all of them are listed. Your prices are violet and are used on every page until you remove them under **Item prices**. They are kept per game server.
- **Buying** uses the lowest listing. **Selling to buy orders** uses the highest buy order. **Selling by sell order** uses 1 silver under the lowest listing, but never more than the average sale price of the last week.
- **How many** is limited by your silver, your weight, your focus and a share of what is sold in a day (20% unless you change it).
- **The order book is checked** for the best 120 results on each page, materials included. Results that only work for an amount nobody is selling are cut down or removed. Farming and labourers are not checked this way. When the price service is too busy to answer within a few seconds, the results are shown marked **not checked**. The real profit is then often much lower. The list updates by itself once the check is done.
- **Better quality** is counted on average. One roll gives 68.9% Normal, 25% Good, 5% Outstanding, 1% Excellent and 0.1% Masterpiece. Every 100 quality points from your specs give one more roll, focus adds 50 points, and the best roll counts. Better ones only sell as many as the market takes.
- **Journals filled while crafting or gathering** are counted as bought empty and sold full. Untick **Fill journals** if you don't carry them.
- **Trips you lose** is how many of a hundred trips through full-loot zones end with losing everything. That part of the income is taken off for Caerleon, the Black Market, hideouts and the Rests, and twice when both the way in and the way out cross them. It starts at 0.
- **Usual prices** are the average of the last week. Days on which somebody paid an absurd price are left out.
- **Melding** takes 50 fragments for an artefact of one class (one of 9 or 10) or 36 for any class (one of 28), and every artefact is equally likely. Artefacts without a known price count as zero. The number of melds stops where the artefacts that carry the profit have reached their share of the daily sales.
- **Return rates** are averages. City, specialty, focus and today's production bonuses are included.
- **Weight** counts the materials too when they are bought somewhere else than where you craft.

## Manual crafting

Pick an item, the place, the number of runs, and where and for how much you buy and sell. Prices start at what the market says, and what you type is only used on that page. Filled in for you: the return rate, today's production bonus, taxes and setup fees, the station fee, and how much of each material you need when what comes back is used again. Amounts and fees are rounded to whole items and whole silver, as in the game. Fame and the journals you could fill are not counted.

## Crafting specs

Your levels on the Destiny Board under crafting, refining and farming. Every page that uses focus counts with what a craft really costs you, item by item. Have them read from the game, or type them in. The game files say what each level is worth, in focus efficiency points: 10,000 points halve the focus cost.

| Spec | The item itself | The rest of its group |
|---|---|---|
| The craft, such as Sword Crafter | | 30 a level for all of it |
| An item, such as Claymore | 280 a level | 30 a level, an artefact weapon or armour 15 |
| A tier of refining | 280 a level | 30 a level for the other tiers |
| A crop or an animal | 200 a level | 100 a level from Crop Farmer, Herbalist or Animal Breeder |

Bags, capes, tools, food and potions differ a little, and that is counted too. Add a character for each one you craft with, and pick whose specs count here or above a list while **Use focus** is on. Specs also give better quality, which is counted under Crafting.

**Read from the game:** tick **Read my specs from the game while I play** and log in to a character. If you are playing already, walk into another zone, or log out and in again: that is when the game sends the levels. They are filled in, under its own name, and kept up to date from then on. Every character you log in to is added the same way.

- It needs [Npcap](https://npcap.com/#download), a free driver that the Albion Online Data client uses too.
- `reader/SpecReader.exe` listens to what the game server sends to your PC, and the program picks out five things: the character's name, its levels, the server's global discount factor, the market pages you open and the mails about your buy and sell orders. The last two have a switch of their own in **Settings**. It sends nothing, changes nothing in the game and does not look at the game's memory or files. Everything stays on your PC.
- It is off until you tick it. The makers of Albion have said that looking at this data is fine as long as you do not change or disturb anything ([the Albion Online Data Project about it](https://www.albion-online-data.com/client-faq)). They can change their mind, so it is your choice.
- After a game update it may say that the specs do not match. Then it waits for the new game files instead of filling in something wrong.

## Prices from the game

While the program reads along, every page of the market you open in a city is used here at once, with how many there are at each price. That goes before the price service until it has something newer.

- The list of your own orders is not taken for the market, and names of other players are not kept.
- Portal towns have markets of their own, which are not used.
- The game sends the market encrypted to some accounts. Then this part does not work, and the program says so.
- Nothing is passed on to the Albion Online Data Project. Their own client does that.

## Today's plan and the trip planner

Both put several results together without counting anything twice: silver, focus, room on the mount, each listing and each buyer. Every step is checked against the order book again with what is left.

- **Today's plan** is one route. It tries the orders in which you can visit the cities, counts every ride, also the empty ones, and stops at the number of rides you allow. At every stop it says what to buy, make and sell. Islands in your list are part of it when the route comes by. What your plots and labourers bring in is sold later, in the cities the calculation shows.
- What rests on fresh prices is **Sure**, and the rest **Needs checking**. Older prices count for half when the plan is made.
- **Look at these first** lists the few old prices that decide most, city by city: those in the plan, and those of deals that could be in it. If the program reads along, looking an item up on the market ticks it off and makes the plan again. You can also double-click a price there and type in what you see.
- **What you have going** counts: the silver in unfinished deals of your profit log is not spent again, and what you still have to sell takes its share of the daily sales. Untick **Count what I have going** to leave that out.
- **The trip planner** tries every order of the cities you want to visit. Goods take room from where they are bought to where they are sold. What your gear and mount are worth is taken off for the trips you lose.

## Which spec next

For every spec it works out what your daily focus earns at the higher level, wherever that focus is then spent best, and compares it with today. Levelling costs what the cheapest crafts, or things to study, cost for the fame it takes, no faster than your share of the daily sales allows. The order is by what it has brought you after three months. Farming specs, Learning Points and study bonuses are not counted.

## Price alerts and the profit log

- Alerts are looked at each time new prices come in, so the program has to be open. A price may be up to three hours old, and the message says so. The same thing is not told again within six hours unless it was over in between.
- **I'm doing this** on a result puts it in the log with what the program said. Fill in what you really got when it is sold. Mails about your orders fill that in for you when you open them in the game, if the program reads along: a sale under **Got**, and a buy order under **Paid**, in place of what the program said it would cost. What you typed under **Paid** yourself stays. Buying from or selling to someone else's order at once sends no mail.
- After three finished deals from the same page, the log says how much of the promised profit you got there. The overview and Today's plan then expect as much of the next ones. The fewer deals there are, the less it changes, and you can turn it off in the log or in **Settings**.

## Backup

**Save a backup** under **Settings** puts your settings, profit log, alerts, specs, islands and own prices in one file, and **Restore a backup** brings them back. The program also keeps a copy by itself in `%APPDATA%\Albion Profit Finder`, so a new version in another folder can offer to bring everything back. When that copy is replaced by one of another folder, the one before is kept as `backup-before.json`. Nothing of this leaves your PC.

## Islands and hideouts

Add as many as you use, guild islands included. Farming and Labourers count all plots and labourers, and show a plan for each island.

- **Plots by level:** an island of your own has 1, 3, 6, 9, 12 and 16 multipurpose plots at levels 1 to 6. A guild island has 4, 7, 10, 13, 16 and 20 building plots. Farms cannot be built on those, so a guild island only counts for crafting and labourers. The small plots are not counted.
- **The farming plan** starts with what earns most a day and moves on to the next when a city would have to take more than your share of its daily sales. With **Use focus**, focus goes where each point adds most.
- **Kinds of labourers:** pick each kind on the island with its tier and how many you have. The plan then gives them journals of their own kind and never above their own tier. The yield you fill in is for a journal of their own tier; each tier the journal is lower brings 50 points more, up to 150%. Labourers without a kind get whatever pays best, which shows what to hire.
- **The labourer plan** buys each journal in the cheapest city you have switched on, and goes to the next city when more than your share of the daily sales would be needed. **Journals from** can limit it to the city of the island. In Today's plan, fetching journals counts as a trip. How many are for sale at the lowest price is not checked, so look before you travel. It sells what comes back in the best city until that has taken its share, then in the next. It stops at the silver you have to spend.
- Without an island in the list, both pages show one plot or one labourer beside each city.

## Where you can craft

| Place | Crafting bonus | Refining bonus | Compared with the cities |
|---|---|---|---|
| City | 18%, and 15% more for its own items | 18%, and 40% more for its own resource | Always |
| Your hideouts | From its power level, and more for the five item types of its zone | 15% in the black zone, 10% on an Avalon road and 10% more for that road's resource | Unless you untick it |
| Your islands, guild islands too | Only the 15% for its city's items | Only the 40% for its city's resource | When ticked |
| Arthur's, Merlyn's and Morgana's Rest | 18%, and 15% more for eight or nine item types | 15% | When ticked |

You can pick any of them under "Craft in", ticked or not. The Rests are not ticked from the start because they would fill the lists with trips through full-loot zones. A hideout and the Rests have no prices of their own in the data, so materials are priced in a city and the finished items are sold in one.

## Good to know

- Prices come from the [Albion Online Data Project](https://www.albion-online-data.com), where players share the markets they open. A price is only as fresh as the last player who looked, so **check the "Oldest price" column** and the price in the game before you spend a lot.
- Running their free data client while you play adds the markets you open, and they show up here on the next refresh.
- The Smuggler's Den is not in that data, so it is not here either.
- **Global discount factor** (Settings) scales transmuting fees and merchant prices. It is read from the game when the program reads along. Otherwise check it once for your server, as described next to the setting.
- Trips to Caerleon and the Black Market cross full-loot zones. The profit only counts the risk of losing it all when you fill in **Trips you lose**.

## Licences of what is included

The titles are set in Alegreya by Juan Pablo del Peral, under the SIL Open Font License (`public/fonts/OFL.txt`). The icons in the menu are from Lucide, under the ISC licence (`public/icons-LICENSE.txt`). Item pictures and names belong to Sandbox Interactive, and this program is not made or endorsed by them.

## For development

No dependencies and no build step for the program itself.

```
src/gamedata.js     downloads the game files and compiles them to data/game.json
src/api.js          price API client, with its rate limits (100 a minute, 300 in five minutes)
src/market.js       prices and sales history in flat arrays, cached in data/cache
src/pricing.js      the rules shared by every search
src/live.js         prices from the market pages the player opens in the game
src/alerts.js       what the player wants a message about
src/log.js          what the player did, trades from their mails, what is still going, and how close the program was
src/backup.js       everything of the player's own in one file, and the copy outside this folder
src/road.js         what the way from place to place means: the stops, the time, and how many lost trips a deal can take
src/updates.js      looks for a newer version of the program on GitHub
src/own.js          the prices the player typed in, laid over the market's
src/specs.js        which specs lower the focus cost of what, from the Destiny Board in the game files
src/specnames.json  what the game calls each of them
src/gamelink.js     starts the helper that listens along with the game, when that is switched on
src/photon.js       unpacks what the game server sends
src/gameread.js     goes through those messages: who is playing, and what is worth keeping
src/specread.js     finds the character's name and spec levels in one
src/marketread.js   finds market pages and trade mails in one
src/manual.js       what the page for manual crafting needs about one item
public/calc.js      the calculation behind it
src/places.js       cities, the player's islands and hideouts, the Rests, and the bonuses each one gives
src/depth.js        order-book check: the amount that earns the most
src/finders/        one file per way to earn; index.js filters, checks and sorts; day.js, trip.js and nextspec.js put several together
src/server.js       web server on 127.0.0.1:8310, only answers its own page
public/             the page; views.js has the filters and columns of every list, app.css the look
launcher/           Launcher.cs and SpecReader.cs, built with build.ps1 (C# 5, the compiler that comes with Windows)
reader/             SpecReader.exe, the helper that passes on what the game server sends
data/               everything downloaded, and your settings; safe to delete, since the backup can bring the settings back
```

- `npm test` runs the formulas against published examples, compares the order-book check with trying every amount, and tests the server.
- `npm run gamedata` fetches the game files again. The program does this by itself when a newer version is out, checked once a week.
- `npm run dev` restarts on changes.
- `build.ps1` builds the .exe again after a change in `launcher/`.
- For a new version, raise `version` in `package.json` and tag the release with the same number (`1.2.0` is `v1.2`). The update message compares the two.
- If a patch changes the shape of the files, raise `FORMAT` in `src/gamedata.js` so old copies are rebuilt.
