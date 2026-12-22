Does late delivery cost Olist its review scores?
================

*R study on the Olist warehouse. Rebuilt by CI from the dbt marts:
`make study` or the [Delivery study
workflow](../../.github/workflows/delivery-study.yml).*

## Answer first

Yes, by a lot. A late order is reviewed **1.93 stars lower** on the 1 to
5 scale than an on-time order **from the same seller** (95% interval
1.88 to 1.99), and it is **16.3 times as likely** to get a one or two
star review. The month-to-month swings in the marketplace’s average
review are mostly late delivery: the late share alone accounts for 84%
of the variation in the monthly average score.

## Data

95,560 delivered orders with a review, placed from January 2017 to
August 2018, from the `fct_orders` and `fct_order_items` marts. An order
is **late** when it was delivered after the date promised to the
customer at purchase; 6.7% were.

## The raw gap

![](figures/raw-gap-1.png)<!-- -->

Late orders average 2.27 stars against 4.29 on time, a gap of 2.02 stars
(bootstrap 95% interval 1.98 to 2.06, 2,000 resamples). The share of one
and two star reviews goes from 9.2% to 62.4%.

## It gets worse with every day late

![](figures/dose-response-1.png)<!-- -->

Arriving early buys little: the bands before the promised date sit close
together, between 4.2 and 4.3 stars. The damage is done in the first
week after the promise: one to three days late already costs about a
star, and from a week late the average settles near 1.7.

## Is it lateness, or something that comes with it?

Late orders differ in other ways: they are worth a little more, they go
disproportionately to north-eastern states (21% of orders to AL arrived
late), and they cluster in some months and with some sellers. Three
models estimate the same thing with fewer and fewer excuses.

| Model                                | Effect of late delivery (stars) |   95% interval |
|:-------------------------------------|--------------------------------:|---------------:|
| Raw difference                       |                           -2.02 | -2.06 to -1.98 |
| With order controls, state and month |                           -1.98 | -2.02 to -1.94 |
| Within the same seller               |                           -1.93 | -1.99 to -1.88 |

The controls are the order value (log), freight as a share of it, the
number of items, whether several sellers shipped it, the customer’s
state and the month. The within-seller model compares each seller’s late
orders with that same seller’s on-time orders, across 2,933 sellers,
with errors clustered by seller. The effect barely moves: it is not that
bad sellers are late and also get bad reviews for other reasons.

On negative reviews, a logistic model with the same controls gives an
odds ratio of 16.3 (15.4 to 17.3): being late raises the chance of a one
or two star review by 51 percentage points on average.

## What it explains at marketplace level

![](figures/monthly-1.png)<!-- -->

March 2018 was the worst month: 18.7% of orders arrived late and the
average review fell to 3.81. Applying the within-seller effect to the
late share alone reproduces the dips around November 2017 and February
and March 2018; it explains 84% of the month-to-month variation.

**For the business:** each percentage point of orders delivered late
costs about 0.019 stars on the marketplace average. Bringing a month
like March 2018 back to the typical late share of 4.3% would be worth
about 0.28 stars. The cheapest lever is the promise itself: the delivery
estimate shown at checkout.

## Limits

- **Observational data.** The within-seller model removes stable
  differences between sellers, not changes over time, such as a seller
  who is overwhelmed in November and slow and careless at once.
- **Only reviewed orders.** Orders without a review are left out; if
  unhappy customers review more often, the marketplace-level figures
  overstate dissatisfaction, though not the late versus on-time
  comparison.
- **Late is measured against the promise,** not against an absolute
  number of days. A long but kept promise counts as on time, which is
  how the customer experiences it too.

<sub>R 4.3.3: dplyr, ggplot2, sandwich and lmtest. Numbers are written
to `results.json`; CI checks them against the last committed run.</sub>
