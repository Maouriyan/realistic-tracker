import { parseDateStr, type DateStr } from "@/lib/dates";

export interface Quote {
  text: string;
  author: string;
}

/**
 * Bundled quotes. Every author died before 1955 and the words are theirs (or an old
 * public-domain translation of them), so nothing here needs a licence.
 */
export const QUOTES: readonly Quote[] = [
  { text: "Lost time is never found again.", author: "Benjamin Franklin" },
  { text: "Well done is better than well said.", author: "Benjamin Franklin" },
  { text: "Dost thou love life? Then do not squander time, for that is the stuff life is made of.", author: "Benjamin Franklin" },
  { text: "Diligence is the mother of good luck.", author: "Benjamin Franklin" },
  { text: "Energy and persistence conquer all things.", author: "Benjamin Franklin" },
  { text: "Beware of little expenses; a small leak will sink a great ship.", author: "Benjamin Franklin" },
  { text: "If you would know the value of money, go and try to borrow some.", author: "Benjamin Franklin" },
  { text: "Remember that time is money.", author: "Benjamin Franklin" },
  { text: "Our life is frittered away by detail. Simplify, simplify.", author: "Henry David Thoreau" },
  { text: "The price of anything is the amount of life you exchange for it.", author: "Henry David Thoreau" },
  { text: "How vain it is to sit down to write when you have not stood up to live.", author: "Henry David Thoreau" },
  { text: "Things do not change; we change.", author: "Henry David Thoreau" },
  {
    text: "If one advances confidently in the direction of his dreams, and endeavors to live the life which he has imagined, he will meet with a success unexpected in common hours.",
    author: "Henry David Thoreau",
  },
  { text: "Nothing great was ever achieved without enthusiasm.", author: "Ralph Waldo Emerson" },
  { text: "Do the thing, and you shall have the power.", author: "Ralph Waldo Emerson" },
  { text: "Write it on your heart that every day is the best day in the year.", author: "Ralph Waldo Emerson" },
  { text: "The creation of a thousand forests is in one acorn.", author: "Ralph Waldo Emerson" },
  { text: "Nothing can bring you peace but yourself.", author: "Ralph Waldo Emerson" },
  { text: "Always bear in mind that your own resolution to succeed is more important than any other.", author: "Abraham Lincoln" },
  {
    text: "Do not act as if thou wert going to live ten thousand years. Death hangs over thee. While thou livest, while it is in thy power, be good.",
    author: "Marcus Aurelius",
  },
  {
    text: "Such as are thy habitual thoughts, such also will be the character of thy mind; for the soul is dyed by the thoughts.",
    author: "Marcus Aurelius",
  },
  { text: "The best way of avenging thyself is not to become like the wrong-doer.", author: "Marcus Aurelius" },
  { text: "We suffer more often in imagination than in reality.", author: "Seneca" },
  { text: "While we are postponing, life speeds by.", author: "Seneca" },
  { text: "Hold every hour in your grasp. Lay hold of today's task, and you will not need to depend so much upon tomorrow's.", author: "Seneca" },
  { text: "Men are disturbed, not by the things which happen, but by the opinions about the things.", author: "Epictetus" },
  { text: "First say to yourself what you would be; and then do what you have to do.", author: "Epictetus" },
  { text: "To see what is right and not to do it is want of courage.", author: "Confucius" },
  { text: "Learning without thought is labour lost; thought without learning is perilous.", author: "Confucius" },
  { text: "The journey of a thousand miles begins with a single step.", author: "Lao Tzu" },
  { text: "He who knows he has enough is rich.", author: "Lao Tzu" },
  { text: "Well begun is half done.", author: "Aristotle" },
  { text: "One swallow does not make a summer, nor does one fine day.", author: "Aristotle" },
  { text: "The beginning is the most important part of the work.", author: "Plato" },
  { text: "This above all: to thine own self be true.", author: "William Shakespeare" },
  { text: "Better three hours too soon than a minute too late.", author: "William Shakespeare" },
  { text: "Our doubts are traitors, and make us lose the good we oft might win, by fearing to attempt.", author: "William Shakespeare" },
  { text: "There is nothing either good or bad, but thinking makes it so.", author: "William Shakespeare" },
  { text: "Procrastination is the thief of time.", author: "Edward Young" },
  { text: "No man is an island, entire of itself.", author: "John Donne" },
  { text: "Genius is one per cent inspiration and ninety-nine per cent perspiration.", author: "Thomas Edison" },
  { text: "Courage is resistance to fear, mastery of fear — not absence of fear.", author: "Mark Twain" },
  { text: "Nothing will ever be attempted, if all possible objections must be first overcome.", author: "Samuel Johnson" },
  { text: "What is written without effort is in general read without pleasure.", author: "Samuel Johnson" },
  { text: "The real price of everything is the toil and trouble of acquiring it.", author: "Adam Smith" },
  { text: "To live is the rarest thing in the world. Most people exist, that is all.", author: "Oscar Wilde" },
  { text: "I am large, I contain multitudes.", author: "Walt Whitman" },
  { text: "The art of being wise is the art of knowing what to overlook.", author: "William James" },
  { text: "Begin to be now what you will be hereafter.", author: "William James" },
  { text: "Chance favours only the prepared mind.", author: "Louis Pasteur" },
  { text: "If there is no struggle, there is no progress.", author: "Frederick Douglass" },
  {
    text: "Success is to be measured not so much by the position that one has reached in life as by the obstacles which he has overcome.",
    author: "Booker T. Washington",
  },
  { text: "They can who think they can.", author: "Virgil" },
  { text: "If you have a garden and a library, you have everything you need.", author: "Cicero" },
  { text: "Seize the day, trusting as little as possible in tomorrow.", author: "Horace" },
  { text: "It is a bad plan that admits of no modification.", author: "Publilius Syrus" },
  { text: "All that we are is the result of what we have thought.", author: "The Dhammapada" },
  { text: "To every thing there is a season, and a time to every purpose under the heaven.", author: "Ecclesiastes" },
  { text: "Slow and steady wins the race.", author: "Aesop" },
  { text: "To be what we are, and to become what we are capable of becoming, is the only end of life.", author: "Robert Louis Stevenson" },
  { text: "No one is useless in this world who lightens the burden of another.", author: "Charles Dickens" },
  { text: "Great is the art of beginning, but greater the art is of ending.", author: "Henry Wadsworth Longfellow" },
  { text: "To strive, to seek, to find, and not to yield.", author: "Alfred, Lord Tennyson" },
  { text: "The best laid schemes o' mice an' men gang aft agley.", author: "Robert Burns" },
  { text: "It's no use going back to yesterday, because I was a different person then.", author: "Lewis Carroll" },
  { text: "Great things are not done by impulse, but by a series of small things brought together.", author: "Vincent van Gogh" },
  { text: "The secret of success is constancy to purpose.", author: "Benjamin Disraeli" },
  { text: "Life is short, the art long, opportunity fleeting.", author: "Hippocrates" },
  { text: "Dripping water hollows out stone, not through force but through persistence.", author: "Ovid" },
];

/** 1 for 1 January … 365 or 366 for 31 December (calendar days, immune to DST). */
export function dayOfYear(date: DateStr): number {
  const d = parseDateStr(date);
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 86_400_000) + 1;
}

/** The quote for a day: the same one all day, then the next. `skip` steps further along the list. */
export function quoteForDay(date: DateStr, skip = 0): Quote {
  const n = QUOTES.length;
  return QUOTES[(((dayOfYear(date) - 1 + skip) % n) + n) % n];
}
