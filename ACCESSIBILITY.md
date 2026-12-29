# Accessibility in TripFlow

Our goal is for travelers to complete a trip from city selection to voting using a keyboard or a narrow screen. When changing the interface, check focus order, action labels and whether error messages explain how to recover.

## Keyboard and screen controls

- Use **Tab** to move forward and **Shift + Tab** to move back.
- Type part of a city name. Use **↑** and **↓** to browse suggestions, **Enter** to choose a city and **Escape** to dismiss the list.
- In the plan and expenses view, use the close button or **Escape** to return to the cards.
- On the [planner sign-in page](https://andzas.github.io/TripFlow/), type a test email and press **Enter**. The password field is optional.

## What we have tested

In the v1.3.1 local demo on Chrome for Windows, we checked keyboard city selection, joining by invitation as a second traveler and voting at a width of 390 pixels.

Some screenshots contain small text. The [project tour](README.md) and [API guide](API/README.md) also describe the main actions and numbers in text. A full screen reader review, cross-browser testing and a WCAG audit are still outstanding.

## Reporting a barrier

[Report an accessibility barrier](https://github.com/AndZas/TripFlow/issues/new?template=03-accessibility.yml) with the page, action, device and browser. If relevant, include the zoom level, assistive technology and where focus gets lost. A text description is enough. Remove personal data and invitation links.
