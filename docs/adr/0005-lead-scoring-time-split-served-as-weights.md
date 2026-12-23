# ADR 0005: Score leads with a logistic regression, split by time and served as plain weights

Status: accepted (v3.0.0)

## Context
Sales wants to know, on the day a lead arrives, which leads to call first. Only three things are known that day:
the channel, the landing page and the weekday. 8,000 leads span about a year, and 10.5% of them sign.

## Decision
- A logistic regression on one-hot channel, landing page (the 20 most common in training, the rest grouped) and
  weekday, with balanced class weights.
- Split by time, not at random: the earliest 75% (6,000 leads) train, the latest 2,000 test, so the model is judged
  on leads that arrived after everything it learned from.
- Report lift by decile and compare with a baseline that ranks by the channel's past close rate, so the model has
  to earn its place.
- At build time, store the intercept and one weight per feature value in the serving database. The API scores a
  lead by adding weights, so production needs neither scikit-learn nor a pickled model.

## Alternatives
- Gradient-boosted trees: no gain to expect from three categorical inputs, and harder to explain to a sales team.
- A random split: leaks the future into training and overstates accuracy.
- Serving a pickled model: ties the API to the exact scikit-learn version that trained it.

## Consequences
- ROC AUC 0.69 on the test period against 0.61 for the channel baseline; the top decile signs at 23.0%, 2.18 times
  the average. A modest model, presented as a way to order a call list.
- Scores are ranks, not probabilities (balanced weights shift the intercept), so the app shows each decile's
  observed close rate instead of a predicted probability.
