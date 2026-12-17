# Vyris 3-minute demo script

One script per target segment. Each one uses the sample data, so you never show a real inbox.

## Before the call

1. Sign in with your demo account.
2. Create the sample data. Either:
   - In the app: open **Review** or **Tasks** and click **Try with sample data**, or
   - From a terminal, for any user: `node --import tsx scripts/seed-demo.mjs you@yourdomain.com` (with `DATABASE_URL` set for the right database).
3. Check that the banner says **Demo workspace** at the top of every page.
4. Afterwards, click **Delete demo workspace** in the banner, or run the script again with `--delete`.

The sample data has three projects, one per segment:

| Project | Segment | Sample emails in Review |
|---|---|---|
| Nile Home Goods (online store) | Ecommerce | Damaged order #4821 (task + reply draft), supplier restock (task) |
| Bright Dental website (client) | Freelancer | Homepage changes before Monday (2 tasks + reply draft) |
| Harbor Coffee launch (agency client) | Agency | Move the launch shoot (2 tasks + reply draft) |

All sample addresses use `example.com`. The demo workspace never reads or sends real email and never writes to a real calendar.

---

## 1. Ecommerce store owner (several stores)

**Their pain:** customer emails, supplier emails and order problems arrive in one inbox, and some get forgotten.

| Time | Click | Say |
|---|---|---|
| 0:00 | Home | "This is what you see each morning: how many email suggestions wait for you, what's due today or late, and unread alerts." |
| 0:30 | Click the **Review** tile | "Vyris read new email and found two things for the store. A customer's order arrived damaged, and a supplier needs a delivery slot." |
| 1:00 | On "Order #4821 arrived damaged", click **Edit** on the task, set the date to tomorrow, click **Approve** | "One click and it's a task in the right store, with a deadline. Nothing happens until you approve it." |
| 1:30 | On the reply draft, click **Edit & send** | "It also drafted the reply. In your real inbox this opens the draft so you can change it and send it. Vyris never sends on its own." |
| 2:00 | Open **Tasks**, choose **List** | "Every task shows which store it belongs to. The one we just approved is linked to the email it came from." |
| 2:30 | Open **Calendar** | "Turn on calendar sync and deadlines appear in Google or Outlook Calendar. Each store gets its own project, so nothing gets mixed up." |
| 2:50 | — | "Connect your Gmail or Outlook and this runs on your real inbox about once an hour." |

## 2. Freelancer (several clients)

**Their pain:** client requests hide in long email threads, and promised dates slip.

| Time | Click | Say |
|---|---|---|
| 0:00 | Home | "Here is what needs you today across all your clients." |
| 0:20 | **Review** | "Dr. Nabil from Bright Dental wants two homepage changes before Monday. Vyris split that email into two tasks and filed them under the client." |
| 0:50 | Click **Approve** on both tasks | "Approve each one, or edit the title, date or client first. **Approve all** approves every suggested task at once." |
| 1:20 | Reply draft for Dr. Nabil, **Edit & send** | "It drafted a reply that confirms the plan. You check it and send it from your own inbox." |
| 1:50 | **Clients & contacts** | "Your client list. Each client has contact details and notes." |
| 2:10 | **Tasks**, then **New task** | "You can also add a task yourself. Pick a client, or leave it in Inbox." |
| 2:40 | Bell icon | "When something urgent arrives, you get a notification here or on your phone." |

## 3. Small agency (several projects and clients)

**Their pain:** the team loses track of who promised what to which client.

| Time | Click | Say |
|---|---|---|
| 0:00 | Home | "This is the team lead's morning view: suggestions waiting, tasks due, alerts." |
| 0:20 | **Review**, "Can we move the launch shoot to Thursday?" | "The client asked to move a shoot. Vyris turned it into two tasks: rebook the photographer and send the shot list." |
| 0:50 | **Edit** on "Rebook the photographer", change priority, **Approve** | "Approve it into the Harbor Coffee project." |
| 1:20 | **Tasks**, open the new task | "The task keeps the email it came from, so anyone on the team can see the context." |
| 1:50 | **Clients & contacts**, then **Team members** | "Invite your team. Share a client's project and assign tasks to people." |
| 2:20 | **Settings**, **Manage integrations** | "Gmail, Outlook and Calendar in one place: status, reconnect, disconnect." |
| 2:45 | — | "Every client stays in its own project, and nothing is sent or scheduled without your approval." |

## Questions you will get

- **"Does it send email for me?"** No. It drafts replies. You send them.
- **"What does it read?"** New email in the connected inbox, to find requests and deadlines. Newsletters and automated mail are skipped.
- **"Can I try it without connecting my inbox?"** Yes: **Try with sample data**, as in this demo.
