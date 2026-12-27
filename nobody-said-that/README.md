# Nobody Said That

A short puzzle about how a language model can say something false after reading only true sentences.

Play it at https://nobody-said-that.hintwise.org.

## What it is

A tiny AI has read a short notebook. Every line in it is true. Asked to finish two words ("Penguins are"), it says
something false ("Penguins are birds that fly at night.") that no line says. Your job is to find the lines that made
it say that.

## How to play

1. Press the lines you think made the AI say the false sentence. They are crossed out.
2. Press **Retrain**. The AI reads only the lines that are left and answers again.
3. The case is solved when the AI's sentence is, word for word, one of the lines still in the notebook. Cross out as
   few lines as you can.

There are 24 cases in four chapters, from one bad line to notebooks of fourteen. **Cases** lists them and marks the
ones you solved.

## How the AI works

It is the smallest kind of language model: it looks at its last two words, counts which word came after them in its
notebook, and takes the most common one. It runs in your browser. No chatbot or model service is called.

## What is stored

You play without an account. The game runs in your browser, and the lines you cross out stay there. Your browser
remembers two things between visits: your choice of light or dark mode, and the cases you solved, each with how
many lines you crossed out and how many tries it took. They stay in this browser until you clear its data for this
site. Some browsers, Safari among them, also clear them by themselves after about a week in which you do not visit.

**Send to a friend** gives your device's share sheet, or your clipboard, a short text: the case number, how many
lines you crossed out, the best possible, your tries and a link to the case. It holds none of the lines.

Visits are counted by HintWise's own analytics, without cookies. For each visit it records the page's address
without the part after the #, the site you came from, how long the page was in view, the kind of device (phone,
tablet or computer), the site of any link you follow out of the page, and the first few error messages if the page
breaks. Your network address and browser are read to tell that day's visits apart, and neither is stored. Which
lines you cross out is never part of it. Nothing is counted when your browser asks sites not to track you.

Signing in to keep your progress comes in a later version, and this section will then say what is kept and how to
delete it.

## One honest limit

The AI is a word counter, not a chatbot. Large chatbots are far bigger and built differently; this game shows one way
a likely sentence can still be false.
