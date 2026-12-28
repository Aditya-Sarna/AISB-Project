# Put the study server online (free, on Google Cloud)

You need about 30 minutes, a Google account and a payment card. Do steps 1 to 3 yourself: they involve your accounts and passwords.

## 1. A web address (2 minutes)
1. Go to **duckdns.org** and sign in.
2. Type a name, such as `our-study`, and press **add domain**. Your address is now `our-study.duckdns.org`. Leave the page open.

Choose it carefully: it is built into every participant's installer.

## 2. Google Cloud (10 minutes)
1. Go to **console.cloud.google.com**, accept the terms and create a project.
2. Open **Billing** and add your card.
3. Still in Billing, open **Budgets & alerts** and make a budget of 1 dollar. Google then emails you if anything costs money. It doesn't stop the costs by itself.
4. If you got the 90-day free trial, press **Activate full account** before it ends. Otherwise Google stops the server when the trial is over. The free server stays free afterwards.

## 3. Install (15 minutes)
1. Go to **shell.cloud.google.com**. In the three-dot menu, choose **Upload** and pick `sovereign-study-server-3.0.0.zip`.
2. Paste this and press Enter:

   ```bash
   unzip -o sovereign-study-server-*.zip -d study && bash study/google.sh
   ```
3. Type your address. When it shows a number, put that number in DuckDNS as the "current ip", press **update ip**, and press Enter.
4. At the end it shows three keys. **Save all three in a password manager straight away.** Without `DATA_KEY`, nobody can ever read the prompts again.

Then open `https://your-address/admin` and sign in with `ADMIN_KEY`.

## 4. After that
- Tell whoever builds the installers the address (only the address, not the keys). They run `PILOT_SERVER=https://your-address npm run build`.
- Try it with one person first, then send participants the installer, `https://your-address/signup` and the `SIGNUP_KEY`.

## Looking after it
- **Each week,** save a copy somewhere other than Google. In Cloud Shell, run this, then use **Download** in the three-dot menu. Prompts and names in it are encrypted; categories, times and counts are not.

  ```bash
  gcloud compute ssh sovereign-study --zone=us-central1-a --command="sudo sh -c 'cat \$(ls -t /var/lib/sovereign-study/backups/study-*.db | head -n 1)'" > study-copy.db
  ```
- **Each month,** run step 3 again. It updates the program and Node, and keeps the data and keys. Security updates of the system install themselves.
- **When the study is over,** export what you need, then delete the server and its address in the Google console, so that they can't start costing money. The server has deletion protection: switch that off first.

## If something doesn't work
Run `google.sh` again: it carries on where it stopped. To see the server's own messages:

```bash
gcloud compute ssh sovereign-study --zone=us-central1-a --command="sudo journalctl -u sovereign-study -u caddy -n 40 --no-pager"
```
