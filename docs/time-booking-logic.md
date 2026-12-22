# Time, Google Calendar and client booking: the logic

Owner's request, 2026-12-22:

1. Plan only today and the next 2 days in full; after that, see only the essentials.
2. See the whole schedule in Google Calendar, prayers and sleep included. Anything added, edited or deleted on the site shows there right away.
3. A client who wants a time sees only free time, which is any time outside the essentials and the lessons already booked.
   - A free time the client picks is confirmed at once, and Ahmed is notified.
   - A button "None of these times suit me" opens the current request flow (Ahmed approves, edits or cancels).
   - Times are shown in the client's time zone. If it can't be read, the client is asked for it.

## The essentials

These are the same numbers as the "Your day after the essentials" table on /time.

| Essential | When |
|---|---|
| Sleep | 6:30, ending at Fajr (bed = Fajr − 6:30) |
| Prayers | 5 a day, 30 min each including the iqama (the page's own prayer windows) |
| Food | the week's food blocks (3 × 30 min) |
| Fitness | the week's fitness blocks (gym days, sport on the day off) |
| Free time | from Isha + 1:30 until bed (partner, family, friends) |
| Day off | the whole day |

Everything else, including job, business, media and learning blocks, can be given to a client.

## 1. Days on /time

- Today, tomorrow and the day after show the full plan, as now.
- From the 3rd day on, Today/Tomorrow navigation and the day view show only the essentials, with the line "Only the essentials: plan this day when it is 2 days away".
- The week template (My week) is not changed.

## 2. Google Calendar ("My day")

- What is synced: today and the next 2 days (it used to be 2 days).
- Each day sends every block, all prayers, and **sleep** (bed → Fajr, as its own event).
- When it is sent: on every save (add, edit, delete, tick), 2 s after the last change, as before.
  - The server's day map creates, updates and deletes events, so a deleted block disappears from Google.
  - A day before the plan start (1 Jan 2027) sends nothing.

## 3. Client booking from free time

### Where the essentials come from

The prayer times and the week live on the page, so /time publishes the essentials beside the week in the shared document (`desk_state.data`). This happens whenever /time loads or the week changes, only when the essentials have changed.

```
doc.timePlan.ess = {
  v: 1,
  tz: "Asia/Dubai",              // the zone the minutes are in (the device's)
  from: "2026-12-22",            // first day covered
  days: {                        // today .. today + 27
    "2027-01-02": [[0, 330, "sleep"], [330, 360, "pray"], ..., [1350, 1440, "sleep"]],
    "2027-01-03": [[0, 1440, "off"]]
  }
}
```

Each item is `[fromMin, toMin, kind]`, local minutes of that day in `tz`, with `toMin` at most 1440. A window that crosses midnight is split at midnight.

### Server

**`GET /api/share?do=free&dur=60`** (client cookie)

- Returns the free start times for a lesson of `dur` minutes, from now + 12 h up to the last published day.
- Starts are on the half hour.
- A start is free when `[start, start + dur]` touches no essential window and no meeting of any client.
- Any lesson waiting for an answer also blocks.
- The response is ISO instants plus Ahmed's zone; the page shows them in the client's zone.
- If nothing has been published yet, the response is `{ free: [], unpublished: true }`, and the page shows only the request flow.

**`POST /api/share?do=book_free { starts_at, duration_min, tz }`** (client cookie)

1. Lock the client (`busy_until`), the same way as other client writes.
2. Check again that the time is still free. If not: 409 `{ taken: true }` and the page reloads the free times.
3. Check the client's hours, by the same rule as approving a request: no booking past the hours they have.
4. Create the meeting, confirmed, exactly as when Ahmed approves a request.
   - It goes into Google through `syncMeetingsToGoogle`.
   - It appears in the client's calendar feed.
5. Tell Ahmed with the existing push and email ("<client> booked <time, Ahmed's zone>").
6. Write it to the client's log.

### Client page (Book)

- A "Free times" list: days, then time chips, in the client's zone (`Intl` zone, or the zone saved on the profile).
- If the zone can't be read, a zone picker is shown first.
- The line under the list says "Times are in your zone: Africa/Cairo (Ahmed: Asia/Dubai)".
- Tapping a chip opens a confirm box with the time in both zones. On "Book", the lesson is confirmed, with a success message.
- Below the chips: **"None of these times suit me"**, which opens the current request form (Ahmed approves, edits or cancels).

## Tests

- Essentials publish: every day covered, no window outside 0..1440, the day off is whole, sleep is split across midnight.
- Free times: no free start overlaps an essential, a meeting or a pending request. The 12-hour notice holds. Correct across client zones (Cairo, New York, London) and a DST date.
- `book_free`: two fast taps or two clients on one slot give only one meeting. A client with too few hours is refused. Ahmed gets one notice.
- Google: 3 days, sleep and prayers in the events, and a block deleted on the site is deleted in Google.
