# Nobody Said That

A short puzzle about how a language model can say something false after reading only true sentences.

Play it at https://nobody-said-that.hintwise.org. No account, no download, nothing to install.

![Case 1 on a phone: the AI's false sentence, "Penguins are birds that fly at night.", above the four true lines of its notebook](screenshot.png)

## What it is

A tiny AI has read a short notebook. Every line in it is true. Asked to finish two words ("Penguins are"), it says
something false ("Penguins are birds that fly at night.") that no line says. Your job is to find the lines that made
it say that.

## How to play

1. Press the lines you think made the AI say the false sentence. They are crossed out.
2. Press **Retrain**. The AI reads only the lines that are left and answers again.
3. The case is solved when the AI's sentence is, word for word, one of the lines still in the notebook. Cross out as
   few lines as you can.

Stuck? Press any word of the AI's sentence to see what it counted before it chose that word. Once a case is solved,
the page shows which true line each piece of the false sentence came from, and what the AI would have said had it
remembered more words.

There are 24 cases in four chapters, from one bad line to notebooks of fourteen. **Cases** lists them and marks the
ones you solved. **Send to a friend** passes on your result, without the answer.

## Make your own

**Make your own** lets you write a notebook of 3 to 16 true sentences. The page lists the things the AI says that
none of your lines say; choose a false one and **Make a link** gives you a link to send. Whoever opens it plays your
case, under a note that someone wrote these lines and HintWise did not write or check them.

## For teachers

The game is a word-count table you can play with: a whole class can see, on a projector, where a false sentence comes
from and take it apart. **How it works** walks through case 1 one word at a time, with the counts the AI made, and says
what large chatbots share with this one and what they do not. A notebook of your own, sent as a link, works the same
way, so students can build a lie for each other.

## How the AI works

It is the smallest kind of language model: it looks at its last two words, counts which word came after them in its
notebook, and takes the most common one. It runs in your browser. No chatbot or model service is called.

## What is stored, and where

You play without an account. The game runs in your browser, and the lines you cross out stay there. If you never sign
in, your browser remembers two things between visits: your choice of light or dark mode, and the cases you solved
while signed out, each with how many lines you crossed out and how many tries it took. They stay in this browser until
you clear them (**My data**, "Clear progress on this device", or the browser's own data for this site), or until you
sign in and answer "Yes" to adding them to your account, which moves them there: each leaves this browser once your
account has it. Some browsers, Safari among them, also clear them by themselves after about a week in which you do not
visit.

**Send to a friend** gives your device's share sheet, or your clipboard, a short text: the case number, how many
lines you crossed out, the best possible, your tries and a link to the case. It holds none of the lines.

**Make your own** keeps what you write in this tab, so a reload does not lose it. Closing the tab clears it, unless
your browser reopens the tab or you duplicate it, which keeps it; pressing **Sign out** clears it too. **Make a link**
puts your lines in the link itself, after the #, and nowhere else: the link is the only copy, HintWise's server never
receives it, and anyone who has the link can read the lines. A friend's case you solve is not added to your cases.

### If you sign in

Signing in (with Google, or with a 6-digit code sent to your email) keeps your progress on any device. It is never
needed to play. Google brings you back to the page you were on; the link in the sign-in email opens the home page in a
new tab, so type the code instead to stay where you are. Signed in, HintWise keeps your email address and name, when
you first and last used this app, and each case you solved, with how many lines you crossed out, how many tries it
took and when. Cases you solved in this browser before signing in join your account only if you answer "Yes" when the
page asks; if saving some of them fails, the page says how many are not in your account yet, with "Try again". You see
your own records; HintWise admins see your email address, your name, when you first and last used the app and how many
cases you solved.

Signing in, or asking for a code, also makes this browser keep more for this site:

- the sign-in itself, as the sign-in service sends it: the keys that keep you signed in, and your account as the
  service holds it, with its id, your email address and, if you used Google, what Google gave it about you, such as
  your name and the address of your Google picture; it stays until you press **Sign out** (do, on a shared computer) or
  delete your account;
- for each Google sign-in you start, a random one-time key, which may stay until you press **Sign out** or clear this
  site's data;
- once you ask for a code: a random id for this browser, which the sign-in service uses against abuse and which stays
  until you clear this site's data, and when you last asked, until you sign in;
- while a case you agreed to add waits to be saved, that case with your account's id, until it is saved, you press
  **Sign out**, you delete your progress, or someone else signs in here;
- if you answer "No", which cases you were asked about, under a code made from your account's id that does not show
  the id, so you are not asked again; it goes when those cases go;
- in this tab, which account signed in here, until you press **Sign out** or close the tab (a tab your browser
  reopens, or a copy of it, keeps it), and the page you were on while Google signs you in, until you are back.

"Clear progress on this device" clears the cases this browser holds; it leaves the rest of this list, your theme and
the notebook in the tab.

Your account and progress are stored by Supabase in the eastern United States. Google is involved only if you sign in
with Google. Resend sends the sign-in email. Cloudflare Turnstile checks that you are not a bot when email sign-in asks
for it.

### Download or delete

**My data** (linked at the foot of every page) downloads your progress as a file, `nobody-said-that-progress.json`,
and deletes your solved cases from your account ("Delete my progress"). Deleting your progress keeps the record of
when you first and last used this app; that record and your solved cases go when you delete your account. Your
sign-in goes with them, unless another app on the same sign-in service still uses it or its removal fails: the page
then says so, and how to have it removed.

**Deleting your account.** HintWise's account service deletes a HintWise account and what every HintWise app keeps for
it. Until that service is set up for this app, **My data** and your account's panel say that deleting your account does
not work here yet: delete it from another HintWise app, which also removes what this app keeps, or email
support@hintwise.org. Once it is set up, "Delete my account" on **My data** does it here.

### Visits

Visits are counted by HintWise's own analytics, without cookies. For each visit it records the page's address
without the part after the #, the site you came from, how long the page was in view, the kind of device (phone,
tablet or computer), the site of any link you follow out of the page, and the first few error messages if the page
breaks. The game also counts when a case is opened, retrained, solved (and whether with the fewest lines), sent to a
friend, and when a link to a notebook of your own is made or opened: each of these carries only the case's number, or
"own" for a notebook of your own. Your network address and browser are read to tell that day's visits apart, and
neither is stored. Which lines you cross out, and what you write in **Make your own**, are never part of it. Nothing is
counted when your browser asks sites not to track you.

## One honest limit

The AI is a word counter, not a chatbot. Large chatbots are far bigger and built differently; this game shows one way
a likely sentence can still be false, and does not show how any particular product works.
