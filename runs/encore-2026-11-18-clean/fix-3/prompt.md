A blind user could not complete a task in this web app. The evidence below comes from Kane CLI, which ran the task as that user. Change the app so the task works for them. Your change only counts if Kane's blind rerun of the same task passes.

Rules:
- Edit only files inside the current directory (the app's source). Do not add tests or test hooks, and do not change the task or the confirmation text.
- You cannot run commands. The app is rebuilt with Vite after you finish, so make careful, type-correct edits.
- Finish with a short plain-text summary of what you changed and why.

# Blind Run fix brief · attempt 3

Kane CLI ran this task as a blind user: keyboard only (Tab, Shift+Tab, Enter, Space, arrow keys), mouse disabled, screen black.

**Task:** Book 2 seats in row F for Friday's show.
At checkout use the name Alex Rivera, the email alex@example.com and the test card 4242 4242 4242 4242 with expiry 12/30 and CVC 123.
**Must end with:** You're going! Order #ENC-4821 · Row F · Seats 14–15

## Kane verdict (result 740, assertion_error.confirmed_product_bug)

**Row F seats are unreachable by keyboard navigation**

> Row F seats have tabindex -1 and Tab skips them, so keyboard-only booking cannot be completed.

Root cause: The Row F seat controls are left out of normal keyboard navigation, so pressing Tab skips over them.

Kane's suggestion: Make available Row F seat controls reachable with the keyboard, with a clear focus indicator, and retest the complete purchase using only Tab, Enter, Space, and arrow keys.

## What Kane did

- 2. [done] navigate: Navigate to http://127.0.0.1:4310/
- 3. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 4. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 5. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 6. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 7. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 8. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 9. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 10. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 11. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 12. [done] press_key: PRIMARY: press the Tab key to navigate to Friday's show
- 13. [done] press_key: PRIMARY: Book 2 seats in row F for Friday's show by selecting Friday's show with
- 14. [done] press_key: PRIMARY: Book 2 seats in row F for Friday's show by navigating the seat map with
- 15. [done] press_key: PRIMARY: press the Tab key to navigate the seat map for booking 2 seats in row F
- 16. [failed] wait: Waiting after determining the Row F seat controls cannot be reached with the keyboard

## What the screen reader said

- 11.7s "Aurora Vale · Neon Tides Tour · Encore, document"
- 22.2s "encore, link"
- 38.5s "Discover, link"
- 46.0s "Venues, link"
- 53.0s "Artists, link"
- 59.1s "My tickets, link"
- 65.8s "Get tickets, link"
- 72.2s "Watch the trailer, link"
- 80.4s "Wed 19 Nov, 8:00 PM, Few left, button, not pressed"
- 88.1s "Thu 20 Nov, 8:00 PM, Selling fast, button, not pressed"
- 95.1s "Fri 21 Nov, 8:00 PM, Selling fast, Opening, button, not pressed"
- 136.7s "Sun 23 Nov, 7:00 PM, Available, button, not pressed"

## Earlier attempts in this loop

- Attempt 1: changed apps/encore/src/components/DateCarousel.tsx, apps/encore/src/components/SeatMap.tsx; Kane's blind rerun failed (750), then failed (750): Checkout requires 64 Tab stops after Row F15, exceeding the remaining step limit; arrow navigation does not move focus.
- Attempt 2: changed apps/encore/src/components/SeatMap.tsx; Kane's blind rerun failed (750), then failed (740): Row F seats have tabindex -1 and Tab skips them, so keyboard-only booking cannot be completed.
