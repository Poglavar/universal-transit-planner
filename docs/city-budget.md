# The budget game

The Play tab plays a transit project through time: the lines earn and cost money, the city sells land,
borrows and expropriates, and published UGT plans rise around the stations. This page says what each
number is and where it comes from. The model is meant to compare projects, not to forecast a budget.

## Files

| File | Holds |
|---|---|
| `web/game-params.js` | every price and rule a player may change, with its standard value and slider range |
| `web/city-finance.js` | the calendar, the list of money movements, loans, and what was paid for each object |
| `web/ugt-plan.js` | a UGT plan by month: what is built, what is cleared, what falls due |
| `web/land-values.js` | what a plan's land is worth, from the land price service and the settings |
| `web/game-save.js` | reading the game in a saved project, and its figures at any day |
| `web/sim-clock.js` | the one clock: play and pause, the speeds, and whether vehicles are shown |
| `web/section-plan.js` | what a section of the network covers, where a track may be cut, what a stretch costs |
| `web/planned-network.js`, `web/section-picker.js` | what is built and what is only planned, and choosing a section on the map |
| `web/budget-game.js`, `web/game-replay.js` | the page: the project fed in, the answers on the map, the timeline |

UGT gives only shapes, floor areas, people, jobs and months. All money is this planner's own estimate,
and UGT has its own; the two share no prices.

## Drawing and playing

There is one mode. The Draw and Play tabs show different things about the same project, and drawing works
in both. Without a budget money has no limit and everything drawn counts as built.

"Play with a city budget" starts a new game on day 0. Everything drawn becomes a plan, dashed on the map: it
costs nothing, brings nothing and carries no trains. Things drawn later start as a plan too. The player clicks
the stations of a section, or a whole track, and builds it. The first section of a line comes with its first
train. A line runs on the stretch with the most built stations.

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

Starting a budget drops the time tried out before it. Going back to money without limit is possible, but
that game is not ranked.

## Riders and fares

A station's daily departures come from the residents and jobs in its walking area. How many of them ride
depends on where the lines go from there: with R residents and jobs in the walking areas of the other
stations joined to it by lines and transfers, the share is R / (R + 15,000). A stop nearby counts little,
since most people would walk: 17 % of it at 650 m, 63 % at 1.5 km, 98 % at 3 km. Trains then carry what
they have room for.

So a first section of two stops earns little, and every section after it makes the earlier ones worth
more. Both numbers are judgements, checked against one fact: Zagreb's trams carried
[121.8 million passengers in 2024](https://www.zagreb.hr/userdocsimages/arhiva/statistika/2024/prijevoz%202024/Prijevoz%20I%20-%20XII.%202024_web.pdf)
on about 66 km of street with tracks (OpenStreetMap), some 5,000 a day per km. A 6 km line across
Zagreb comes out a little below that.

People who can walk to several stations are counted at each, so stations set very close together earn
too much. A new line is not joined to the existing trams.

## The saved game

`project_data.game` holds the opening balance, `entries` (one per sale, purchase and loan; building,
charges and works once a month), `months` (fares, transfer, running costs, loan payments, residents,
jobs, riders a day), the changed settings, the loans, the day and payment of everything on the map
(`null` for what is only planned), and the UGT plans with the land prices they were played at. The balance
is the sum of the first three, which the replay and the leaderboard both use. Planner 1.9.0 saved totals under `finance`; those open with
the same balance, sales and loans, and are not ranked when saved again, since their months are unknown.

The "With a budget" leaderboard takes games played at the standard settings, with a budget all along,
that paid for at least 90 % of the tracks and stations at standard prices. The server
adds the record up again and refuses one that does not match. It cannot check fares and running costs.
Its standard values repeat those of `game-params.js`: change both together.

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
