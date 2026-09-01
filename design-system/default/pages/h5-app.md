# H5 Application Override

Applies to the diner and administrator H5 screens for “今天吃什么”. This file overrides the generic grocery direction in `../MASTER.md`.

## Direction

- Product character: warm family meal coordination, not grocery e-commerce.
- Style: restrained flat UI, content-first, food imagery where available, no gradients or decorative illustrations.
- Primary action: warm coral `#B94F3C` on white; completed state `#2F7650`; serving state `#A86619`.
- Canvas `#F7F7F5`, surface `#FFFFFF`, primary text `#202521`, secondary text `#56605A`, border `#DDE3DD`.
- System Chinese font stack; type scale 12 / 14 / 16 / 18 / 24 px; input text stays at 16 px on mobile.
- Radius 8 px for cards and controls. Pills are reserved for statuses and tags.
- Motion is functional only, 100-200 ms, and disabled when reduced motion is requested.

## H5 Rules

- Diner ordering uses date strip, meal segmented control, fixed-width type navigation, and a scrollable dish list.
- The order action bar sits above the four-item bottom navigation and reserves safe-area padding.
- Minimum target size is 44 x 44 px. Icon controls require accessible names and visible focus.
- Statuses always include text; color is supporting information only.
- At 375 px, type navigation stays 76-84 px and dish content uses `min-width: 0` to prevent horizontal scrolling.
- Administrator screens use bottom navigation on phones and a left rail at 1024 px and above.
