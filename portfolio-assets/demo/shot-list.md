# Silent Demo Shot List

Target duration: approximately 75 seconds. Use the real browser UI at a consistent desktop viewport. All data is synthetic.

| Time   | Screen                                 | Action / emphasis                                                                                                                                |
| ------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0–10s  | `01-lead-submission.png`               | Show the completed synthetic Northstar Analytics enquiry. Hold long enough to read the business request.                                         |
| 10–18s | Live public success state              | Submit the enquiry and show “Thanks — your request has been received.”                                                                           |
| 18–28s | `02-review-queue.png`                  | Move to the admin review queue. Highlight the uncertain lead, score, and confidence.                                                             |
| 28–40s | `03-human-review.png`                  | Open the review detail. Show the request summary, automated tier, score, confidence, and review flag.                                            |
| 40–50s | `04-completed-pipeline.png`            | Show the completed pipeline with qualification, CRM, follow-up, and sales notification all marked `SUCCEEDED`.                                   |
| 50–63s | `05-safe-retry.png`                    | Show a definitive technical failure with sanitized error text, attempts `1 / 3`, and retry eligibility. Do not press retry during the recording. |
| 63–75s | `06-ambiguous-delivery-protection.png` | Show the `SLACK_TIMEOUT` warning and the disabled normal retry policy. Hold on the duplicate-avoidance message.                                  |

The current capture environment did not provide a safe browser-only screen-recording path: the browser capture session is headless/CDP-driven, while the available X11 display also contains unrelated desktop windows. Do not record that display for the portfolio video. The screenshots and this shot list can be used to record the sequence manually later.
