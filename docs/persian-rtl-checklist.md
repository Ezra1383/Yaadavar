# Persian, RTL and Jalali checklist

Use this list during the usability sessions on the branch PCs. The first column was checked during development; the second is for the facilitator to tick with real staff. Report anything wrong with **Report a problem → Persian / dates**.

| # | Check | Development check | With staff |
|---|---|---|---|
| **Layout (right to left)** ||||
| 1 | Whole screen mirrors: menu on the right, back arrows and chevrons point the right way, table columns run right to left | ✅ | ☐ |
| 2 | Alert pop-ups appear at the top **left** in Persian (top right in English) | ✅ | ☐ |
| 3 | Forms: labels, error messages and buttons line up on the right; dialogs open with Persian text right-aligned | ✅ | ☐ |
| 4 | Phone numbers, policy numbers and national IDs stay in reading order (۰۹۱۲… not reversed), including inside Persian sentences | ✅ | ☐ |
| 5 | Mixed text (an English name inside Persian, or "SUS", "CSV") does not jump around | ✅ | ☐ |
| 6 | The change log shows arrows that point from the old value to the new one in Persian (←) | ✅ fixed | ☐ |
| **Digits and numbers** ||||
| 7 | All numbers on screen use Persian digits: counts, dates, times, amounts, phone and policy numbers | ✅ | ☐ |
| 8 | Amounts use the Persian thousands separator (۲٬۰۰۰٬۰۰۰ ریال) | ✅ | ☐ |
| 9 | Percentages use ٪, and decimals (SUS scores) use ٫ | ✅ fixed | ☐ |
| 10 | Lists in sentences use the Persian comma (،) | ✅ fixed | ☐ |
| 11 | Typing Persian digits (Persian keyboard) works in every field: mobile, national ID, amounts, dates, time, policy number | ✅ | ☐ |
| 12 | Typing names with an Arabic keyboard (ي، ك) saves them as Persian ی، ک, and search finds them either way | ✅ fixed | ☐ |
| **Jalali dates** ||||
| 13 | Today's date in the header and on the Today list is the right Jalali date | ✅ | ☐ |
| 14 | Calendar conversion matches the official calendar: every day 2000–2030 (11,323 days) compared with the browser's built-in Persian calendar, 0 differences | ✅ | – |
| 15 | Esfand has 30 days in leap years (1399, 1403, 1408) and 29 otherwise | ✅ | ☐ |
| 16 | Date fields accept ۱۴۰۵/۰۹/۲۲ as well as 1405/9/22; the date picker shows Persian month names | ✅ | ☐ |
| 17 | Dates in the change log, feedback list and usability sessions are Jalali (no Gregorian dates on screen) | ✅ fixed | ☐ |
| 18 | Date picker weeks start on Saturday (ش ی د س چ پ ج) | ✅ | ☐ |
| 19 | Monthly installments that fall on the 30th/31st move to the last day of shorter months (31 Shahrivar → 30 Mehr; 30 Bahman → 29 Esfand, or 30 in a leap year) | ✅ | ☐ |
| **Time** ||||
| 20 | Times (call-back time, last call, change log) are Tehran time, even if the PC's clock is set to another zone | ✅ fixed | ☐ |
| 21 | Call-back alerts fire at the right time on the branch PCs | ✅ (simulated) | ☐ |
| **Language and wording** ||||
| 22 | Every screen is in Persian: no English words except names | ✅ | ☐ |
| 23 | Insurance terms match what the branch says (عمر و تامین آتیه، شخص ثالث، بدنه، قسط، تمدید…) | – | ☐ |
| 24 | Error messages are understandable to staff | – | ☐ |
| 25 | Client names sort in Persian alphabetical order (پ after ب, چ after ج, گ after ک) | ✅ fixed | ☐ |
| **On the branch PCs** ||||
| 26 | Font is readable at the usual screen size and zoom (the portal uses Vazirmatn if installed, else Segoe UI / Tahoma) | – | ☐ |
| 27 | Printing (task cards, SUS form) keeps right-to-left layout and Persian digits | – | ☐ |
| 28 | Exported CSV opens in Excel with Persian text readable | – | ☐ |
| 29 | Desktop notifications show Persian text correctly in Windows | – | ☐ |

## Fixed during the development check

- Audit entries showed Gregorian dates (2026-12-10) and English status words. Now they show the Jalali date and translated statuses.
- Times showed the PC's time zone. They now always use Tehran time (`APP_TZ`), like "today" and call-back times.
- Latin "%", "." and "," appeared next to Persian digits. They now use ٪, ٫ and ،.
- Names typed with an Arabic keyboard (ي، ك) did not match names typed with a Persian keyboard. Input is now normalised.
- Name lists sorted by Unicode code point (پ, چ, ژ, گ at the end). They now use Persian collation.

## Still to check with staff

Items 23–29 need the real branch PCs, printers and staff:
- **Fonts:** no Persian font is bundled. If Segoe UI/Tahoma look poor on the branch PCs, add the Vazirmatn web font (free, OFL licence) to `public/`.
- **Keyboard:** development tests used simulated input. Have each participant type a name and a mobile number on their own Persian keyboard layout (item 11–12).
