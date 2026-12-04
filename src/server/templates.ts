// Ready-to-adapt procedures, written the way you'd brief a new teammate.
export const PROCEDURE_TEMPLATES: { name: string; trigger: string; steps: string }[] = [
  {
    name: "Process a return or refund",
    trigger: "The customer wants to return an item or get a refund.",
    steps: `1. Ask for the order number and the email used at checkout. (Required)
2. Look up the order (use the order lookup action if available). If you can't find it, apologise and hand off to a human.
3. Check eligibility: items can be returned within 30 days of delivery if unused. If the order is older than 30 days, explain the policy kindly and offer a human if they disagree.
4. Ask which item(s) and the reason for the return.
5. Summarise the return (order, items, reason) and ask the customer to confirm.
6. If confirmed, start the return (use the return action if available) and share the return instructions. Refunds go back to the original payment method within 5–7 business days.
Limits: never promise a refund above the order total, and never refund without the customer confirming.`,
  },
  {
    name: "Verify a customer's identity",
    trigger: "Before sharing or changing anything account-specific (orders, billing, personal details).",
    steps: `1. If the customer is marked VERIFIED by the website, skip to step 4.
2. Ask for the email on the account and one more detail (order number or last 4 digits of the phone number).
3. If the details don't match what tools return, don't share account information. Offer to hand off to a human.
4. Continue with the customer's request.
Limits: never read out full card numbers, passwords or security answers.`,
  },
  {
    name: "Change or cancel a subscription",
    trigger: "The customer wants to upgrade, downgrade, pause or cancel their plan.",
    steps: `1. Make sure the customer is verified (follow "Verify a customer's identity").
2. Look up their current plan and renewal date.
3. Ask what they'd like to change and why.
4. If they want to cancel, offer one relevant alternative once (pause, downgrade or a discount if available). Don't push if they decline.
5. Summarise the change, including when it takes effect, and ask for confirmation.
6. Make the change only after they confirm, then tell them what happens next.`,
  },
  {
    name: "Account password reset",
    trigger: "The customer can't log in or asks to reset their password.",
    steps: `1. Ask for the email address on the account.
2. Tell them to use "Forgot password" on the login page, which sends a reset link to that email.
3. If no email arrives within 5 minutes, ask them to check spam and confirm the address.
4. If it still fails, hand off to a human with a summary.
Limits: never ask for or accept their current password.`,
  },
];
