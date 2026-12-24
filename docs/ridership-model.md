# The ridership model

How many people ride the drawn lines is one question with one answer format, in `web/demand-models.js`. A
model gets the open stations, the lines with their running times and how often trains come, the fare, and the
residents and jobs of the city, and gives back boardings a day per line and station and the kilometres
ridden. The game, the Draw tab and the passengers on the map all use that answer.

## Swapping or tuning it

`demand.model` in the city manifest names the model. To add one, write a function with the same input and
output and add it to `MODELS`; nothing else changes. `test/demand-models.test.mjs` runs the same checks
on every model in the list. The parameters of the four-step model are in `PURPOSES`, `TRAVEL` and
`TRANSIT_NEST` at its top, and how the city travels today is `demand.today` in its manifest. The model fits
itself to the city when the page loads, so nothing has to be rebuilt after changing either.

| Model | What it needs | What it does |
|---|---|---|
| `four-step` | residents and jobs of the whole city | the standard model of transport planning, below |
| `reach` | only the stations' walking areas | a station's people ride by how many residents and jobs the lines join it to: with R of them, R / (R + 15,000) |

A city without its own data, or whose data does not load, gets `reach`.

## The four steps

The structure and all parameters come from one published set, *Travel Demand Forecasting: Parameters and
Techniques* ([NCHRP Report 716](https://nap.nationalacademies.org/catalog/14665/travel-demand-forecasting-parameters-and-techniques),
Transportation Research Board, 2012), made for cities that have no survey of their own. It is American, so
it is fitted to Zagreb's own figures afterwards.

1. **Trips made.** Each resident makes a fixed number of trips a day, 14 % to work and 86 % for the rest
   (the household rates for cities over 500,000, Tables C.5 to C.7). How many trips is Zagreb's own figure, below.
2. **Where to.** Trips go to jobs, shops and homes, and thin out with travel time by the gamma function
   `t^b · e^(c·t)`: b −0.812 and c −0.0372 to work, b −1.954 and c −0.0314 for the rest (Table 4.5,
   "Medium MPO 1", a city of Zagreb's size). Trips to work go to jobs, 1.2 each; the rest 2.0 a job and 0.5
   a resident, chosen within the ranges of Table 4.4. A new line changes how people travel, not where to.
3. **By what.** Car, transit, bicycle or walking, by a nested logit. A minute on board weighs −0.025 to
   work and −0.020 otherwise, a minute of walking or waiting −0.050 and −0.060, a euro −0.25 and −0.30
   (Model E of Tables 4.8 and 4.11, a dollar taken as a euro). The new line and today's trams and buses
   share a nest with coefficient 0.5: people choose more easily between the two than between them and a car.
4. **Which way.** The quickest over the lines: walking to a station at 4.8 km/h, at most 1.6 km, half the
   time between trains as the wait, the ride, and 3 minutes for a change. One end of the trip may also be
   ridden by today's transit, with its own walk and wait.

Speeds of the rest, all assumptions but one: a car 25 km/h, 4 minutes to park and walk, 0.15 EUR per km; a
bicycle 14 km/h; streets 1.3 times the straight line; today's transit 16 km/h, ZET's own mean, with a
6-minute walk and a 5-minute wait. Today's network is not mapped: it is taken to be equally good everywhere.

## Fitted to Zagreb

`GET /buildings/estimate-cells` gives the residents and jobs of the city in squares of 500 m, 1,650 with at least
100 of them in December 2026 (98 % of residents), from the building estimates of cadastre-data. Constants for each way of travelling are set so that, with nothing new built, the model repeats two facts:

- 46 % of trips by car, 40 % by transit, 11 % on foot and 3 % by bicycle, from the city's 2017 survey as
  quoted in the [Greenway study](https://eko.zagreb.hr/UserDocsImages/greenway/Revizija-SI_Greenway_FINAL_112023.pdf);
- ZET's 179.1 million passengers in 2024
  ([annual report](https://www.zet.hr/UserDocsImages/Dokumenti%20i%20obrasci%20za%20preuzimanje/Poslovna%20izvje%C5%A1%C4%87a%20ZET/Poslovno%20izvjesce-2024.godina.pdf?vel=796256)),
  at 1.3 vehicles a trip, an assumption. That makes 1.17 trips a resident a day, fewer than surveys find,
  which usually count short walks too.

A 6.3 km tram from Radnička across the Sava to Siget, with three trains, then carries about 5,000 people a
day. Zagreb's whole tram network carries some 5,000 a day per km, so a single new line beside the present
network does far less than the trams people already have. The model has not been checked against a line that
opened: Zagreb has had none lately.

## Limits

Traffic does not slow down, trains are never too full to be pleasant (they only stop taking people past a
quarter of their places over the whole day), and people from outside the city are missing. Residents who move
in with a neighbourhood plan are placed at its middle.
