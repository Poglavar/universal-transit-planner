# The budget game

The Play tab plays a transit project through time: the lines earn and cost money, the city sells land,
borrows and expropriates, and published UGT plans rise around the stations. This page says what each
number is and where it comes from. The model is meant to compare projects, not to forecast a budget.

## Files

| File | Holds |
|---|---|
| `web/game-params.js` | every price and rule a player may change, with its standard value and slider range |
| `budget` in `config/cities/<city>.json` | what things cost in that city: the figures below are Zagreb's |
| `web/city-finance.js` | the calendar, the list of money movements, loans, and what was paid for each object |
| `web/ugt-plan.js` | a UGT plan by month: what is built, what is cleared, what falls due |
| `web/land-values.js` | what a plan's land is worth, from the land price service and the settings |
| `web/game-save.js` | reading the game in a saved project, and its figures at any day |
| `web/sim-clock.js` | the one clock: play and pause, the speeds, and whether vehicles are shown |
| `web/section-plan.js` | what a section of the network covers, where a track may be cut, what a stretch costs |
| `web/planned-network.js`, `web/section-picker.js` | what is built and what is only planned, and choosing a section on the map |
| `web/build-time.js`, `web/works-progress.js` | how long a section takes to build; what is under way, how far it has got, and saying when it is done |
| `web/demand-models.js` | how many people ride ([ridership-model.md](ridership-model.md)) |
| `web/budget-game.js`, `web/game-replay.js` | the page: the project fed in, the answers on the map, the timeline |

UGT gives only shapes, floor areas, people, jobs and months. All money is this planner's own estimate,
and UGT has its own; the two share no prices.

## Drawing and playing

There is one mode. The Draw and Play tabs show different things about the same project, and drawing works
in both. Without a budget money has no limit and everything drawn counts as built.

"Play with a city budget" starts a new game on day 0. Everything drawn becomes a plan, dashed on the map: it
costs nothing, brings nothing and carries no trains. Things drawn later start as a plan too. The player clicks
the stations of a section, or a whole track, and orders it. A section is paid for when work on it starts and
opens when it is done; until then it earns and costs nothing to run. The first section of a line comes with
its first train, which starts when the section opens. A line runs on the stretch with the most open stations.

A section is cut from the track 5 m beyond the platforms at its ends, clear of curves and slopes between
levels. A free end of up to 300 m is built with the last station. Cutting keeps the heights drawn and the
ground samples, so the parts together cost what the whole did.

The Draw tab prices a section the same way, with stations and without trains.

## Time

A year has 365 days and twelve equal months. Fares, the city's transfer, running costs, loan
instalments and what plans owe move once a month, so a game comes out the same at any speed. One clock
has two kinds of speed: at 1 to 360 times trains run through the day and the calendar stands still; at a
year in 3 minutes to 5 seconds the calendar moves. Below a minute per year vehicles are hidden and their
passengers are not simulated. Fares do not depend on them: they come from the demand model and what each
line's trains can carry.

**Building** takes as long as the slower of the tracks and the stations, which are built side by side. The
tracks take the months of their slowest kind of structure before the first metre, and then so many per km:

| Structure | Before | Per km | | Station | Months |
|---|---|---|---|---|---|
| On the ground | 12 | 1.8 | | On the ground | 6 |
| Embankment, cutting | 12 | 2.5 | | Raised, in a cutting | 18 |
| Viaduct, bridge | 15 | 3 | | Shallow, covered | 36 |
| Tunnel | 24 | 6 | | Deep | 48 |

A depot takes 24 months. The numbers are fitted by hand to works from start to opening, as Wikipedia dates
them: the Jokeri light rail in Helsinki (25 km, 52 months), Tampere (15 km, about 52), Olsztyn (11 km, 39),
the central part of Warsaw's metro line 2 (6 km, about 60) and Budapest's metro line 4 (7.4 km, about 96).
They come within a third of each; `test/build-time.test.mjs` checks that. Planning and permits before the
works are not counted, and there is no limit on how much is built at once. A slider scales the time.

**Expropriation** takes 530 days, about a year and a half: in the city's register of cases (the
zagreb-izvlastenja data) the middle case took 497 days from the request to the decision, over 294 cases,
and 33 more to become final. One case in ten took over five years. It is paid for at the start.

What is under way is listed in the Play tab with a bar, and shown on the map and in the sheet of the track,
station or parcel. The end of each is announced; the opening of a section also pauses the game, unless the
player turns that off.

Starting a budget drops the time tried out before it. Going back to money without limit is possible, but
that game is not ranked.

## Riders, fares and running costs

How many people ride is the ridership model's answer, on its own page: [ridership-model.md](ridership-model.md).
Trains carry them as far as they have room, a quarter of their places over a whole day.

**A ride brings 0.20 EUR.** ZET earned 37.9 million EUR from tickets and passes on 179.1 million passengers in
2024, 0.21 each, because most ride on passes and free of charge. The slider also changes how many people
ride, since the fare is part of the ridership model.

**Running costs** have three parts, the usual way of splitting an operator's accounts:

| Part | Cost | From |
|---|---|---|
| An hour a train is out | 39 EUR | ZET's staff, 102.2 million EUR, over 2.62 million vehicle hours (41.95 million km at 15.99 km/h) |
| A km travelled by one place | 0.011 EUR | the rest of ZET's 183.5 million EUR without depreciation, less upkeep below, over 5,226 million place-km |
| Upkeep a year | 120,000 EUR a km of tram track, 60,000 a stop, 250,000 a depot; more for railways | this planner's estimate |

**A new train** costs 3.5 million EUR on a tram line (ZET's order of December 2026: 20 for 69.8 million), 6 million on
a railway (a round figure above the 5.3 million paid per electric unit in 2020) and 4.5 million on a monorail, an
assumption between the two.

Trains run 18 hours a day at the line's top speed, less the time lost at stops, and a round trip takes 10 %
longer than the ride. A tram on its own track comes to about 3.40 EUR a km before upkeep; ZET's vehicles come to 3.80 at half the
speed, buses included. ZET's fares cover under a fifth of its costs, and a new line here does no better:
**lines lose money every year**, and the city's yearly transfer has to carry them. All ZET figures are from its
[annual report for 2024](https://www.zet.hr/UserDocsImages/Dokumenti%20i%20obrasci%20za%20preuzimanje/Poslovna%20izvje%C5%A1%C4%87a%20ZET/Poslovno%20izvjesce-2024.godina.pdf?vel=796256).

## The saved game

`project_data.game` holds the opening balance, `entries` (one per sale, purchase and loan; building,
charges and works once a month), `months` (fares, transfer, running costs, loan payments, residents,
jobs, riders a day), the changed settings, the loans, the day and payment of everything on the map
(from when to when it was built; `null` for what is only planned), and the UGT plans with the land prices they were played at. The balance
is the sum of the first three, which the replay and the leaderboard both use. Planner 1.9.0 saved totals under `finance`; those open with
the same balance, sales and loans, and are not ranked when saved again, since their months are unknown.

The "With a budget" leaderboard takes games played at the standard settings, with a budget all along,
that paid for at least 90 % of the tracks and stations at standard prices. The server
adds the record up again and refuses one that does not match. It cannot check fares and running costs.
Its standard values are those of `game-params.js`, of which the API ships a copy: after changing them, run
`scripts/sync-transit-pricing.mjs` in the API and release it with the planner, or new games are not ranked.

## Land prices

Prices come from a service with one contract ([provider-contracts.md](provider-contracts.md#land-prices)).
For Zagreb it answers with the assessed land value (PPV) of the block. Without one it takes the nearest
valued blocks, and further away the Zagreb median scaled by the statistics office's flat prices. Such
prices are marked in the app.

A plot in a plan is worth what a developer can pay for it with the plan's building on it: 80 % of the
floor area sold at the price of new flats, less the developer's margin, less building costs with 15 %
for design and fees, each storey 1.5 % dearer than the one below. That is the residual land value of
zagreb.lol/neboderi. It is never below today's price, which comes from land sold under today's rules.
Shops and offices count as flats. New flats sell at the statistics office's (DZS) latest half-year price
for Zagreb without VAT, scaled by assessed flat values nearby. Building costs are the Chamber of
Architects' (HKA) for apartment buildings.

The developer's margin is 7 %, not neboderi's 15 %. At 15 % land in an average location is worth
nothing, while 114 plots offered for sale in 2026 with room for over 1,000 m² asked a median of about
170 EUR per buildable m², which 7 % reproduces.

**Land near a station** sells for 5 % more within 500 m in a straight line of a station with trains.
Studies disagree, so the slider goes from 0 to 25 %:

- 66 estimates from 46 studies run from 1.1 to 27.3 %, highest around 500 m and gone by 1.6 km, light
  rail 4 points below heavy rail ([Rennert 2022](https://researchonline.lse.ac.uk/id/eprint/115511)).
- A new tram in Olsztyn had no measurable effect once open
  ([Olsztyn](https://jtlu.org/index.php/jtlu/article/view/1557/1573)).
- Flats near the tram in Podgórze, Kraków, cost over 600 PLN/m² more within 500 m
  ([Kraków](https://studreg.uw.edu.pl/dane/web_sril_files/604/2017_4_maciuk_biskup.pdf)).
- Tampere's rose 7.4 % within 800 m after the tram was announced
  ([Tampere](https://aaltodoc.aalto.fi/items/0909f115-e980-43f0-8795-4b71f6acf165)).

The premium counts only when the city sells. An owner whose land the city buys is not paid the gain the
project itself brings.

## What the city pays for in a plan

The city sells its own part of each plot; nothing is built or cleared there before the sale. Other
owners build when the plan says and pay the development charge when they start: 16 EUR per m³, the zone
III rate everywhere, since the charge zones are not in the database.

Streets, parks and squares are paid for when work on each starts, never before the plan's first
building. Rates are per m² without VAT, plus 15 % for design and supervision. They are rounded from
city contracts (EOJN) over areas measured in road and OpenStreetMap data, so they are rough:

| Kind | Rate | Contracts |
|---|---|---|
| Street | 150 EUR | Klin extension 198 (new, with a bridge); Saljska 107, Kalabarovo vrelo 79, Virovitička 67 (rebuilt, if the contract covers the whole street) |
| Square | 200 EUR | Meštrovićev trg about 210 of paving; Stara Vlaška 840, in stone |
| Park | 30 EUR | Park mladenaca about 12, mostly existing lawn; raised by judgement for a small park with paths, playground and lighting |
| Lake | 30 EUR | none found; counted as a park |

With the works the city buys the private land under them, and the buildings cleared there by the share
of the footprint taken. Expropriating a parcel also pays for its buildings. The city's own land sells at
the land value alone, since its buildings are run down. What a building is worth on top of its land is
`buildings.building_value` in cadastre-data (`api/ddl/buildings/054_building_value.sql`).

A thing is settled once, at that month's price: moving a slider later neither bills nor refunds it.

## Known limits

Prices stay flat for the whole game, without inflation or renewal of trains and tracks. Any amount of
land can be sold at once. A city-owned
company counts as private where the land register lists it as a company.
