# Love & marriage

A small relationship game for groups. Everything is per bot session and saved automatically.

## Commands

| Command | What it does |
|---------|--------------|
| `.date @user` | Sends a dating request. They answer `.accept` or `.refuse` (open for 30 minutes). |
| `.marry @user` | Proposes marriage. `.marry` alone proposes to your partner. |
| `.lover @user` | Adds a lover to your relationship (you need a partner; they must accept). Max 3. |
| `.adopt @user` | Adopts a person as your child (they must accept). |
| `.adopt <name>` | Adopts a made-up child with that name. Max 5 children. |
| `.accept` / `.refuse` | Answer the request sent to you. |
| `.cancel` | Withdraw the request you sent. |
| `.breakup` (alias `.divorce`) | End your relationship. `.breakup @lover` drops a lover instead. |
| `.love [@user]` | Status: partner, days together, lovers, children, points. |
| `.marrytop` | Top 10 people (this group). |
| `.marrydaily 7:00 [+5]` | Every day at that time the bot names the **couple of the day**. `off` turns it off. Group admins. |

## Kiss and hug

- Kiss or hug your **partner** → "kissed their partner", **+1 pt** (max 10 per day).
- Kiss your **lover** or **anybody else** while you are in a relationship → "is cheating on @partner with @…", **−3 pts**.
- Hugging a friend, or kissing/hugging your own child, is not cheating. Single people get the normal reaction.

## Points

| Event | Points |
|-------|--------|
| Each day dating/married | +10 |
| Each day per child | +2 |
| Kiss/hug your partner | +1 |
| Cheating kiss | −3 |
| Each message you send (people in a relationship; the bot does not need to be involved) | +0.1 |

Points earned together are kept after a break-up.

## Couple of the day

People who are dating or married only appear with their partner. Everybody else is paired with another single member.
Time zone: add an offset (`.marrydaily 7:00 +5` = UTC+5); without it the bot's server clock is used.
If the bot was offline at that time, it still posts when it comes back within 2 hours.
