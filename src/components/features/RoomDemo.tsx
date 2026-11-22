'use client';

import { Link2, ThumbsUp } from 'lucide-react';
import { Stage } from '@/src/components/stageshow/kit/stage';
import type { Act } from '@/src/components/stageshow/kit/act';
import { Bar, Text, Window } from '@/src/components/stageshow/kit/window';
import { Row } from '@/src/components/stageshow/kit/parts/Row';
import { Facepile } from '@/src/components/stageshow/kit/parts/Facepile';
import { Button } from '@/src/components/stageshow/kit/controls/Button';
import { Count } from '@/src/components/stageshow/kit/motion/Count';
import './room-demo.css';

// A NextUp room, told in three beats (Stageshow, gold: examples/linear for the
// wide-hero framing, examples/reorder for the rows trading places):
// 1. Opening: the room is already mid-video, friends in the facepile.
// 2. Friends react: two emoji float up over the video.
// 3. You upvote "Acoustic sessions": the button fills, 2 rolls to 3, and the
//    row glides above "Late night jazz" to the top of Up next.
// Plays once and holds the payoff (the Hero dropped endless animations on
// purpose). Only interface NextUp really has: no shared cursors.
// Real strings: room name, Invite, the playing title, Up next, the two titles
// that trade places and their counts. Everything else is Bar filler.

const img = (id: string, w: number) => `https://images.unsplash.com/photo-${id}?w=${w}&q=70&fit=crop&crop=entropy`;

type Item = { id: string; title: string | null; bar: number; votes: number; thumb: string };

const ITEMS: Item[] = [
  { id: 'jazz', title: 'Late night jazz', bar: 0, votes: 2, thumb: '1516280440614-37939bbacd81' },
  { id: 'acoustic', title: 'Acoustic sessions', bar: 0, votes: 2, thumb: '1511379938547-c1f69419868d' },
  { id: 'f1', title: null, bar: 118, votes: 1, thumb: '1470225620780-dba8ba36b745' },
  { id: 'f2', title: null, bar: 96, votes: 1, thumb: '1459749411175-04bf5292ceea' },
  { id: 'f3', title: null, bar: 132, votes: 0, thumb: '1516280440614-37939bbacd81' },
  { id: 'f4', title: null, bar: 104, votes: 0, thumb: '1511379938547-c1f69419868d' },
];

const ROW = 60; // one queue slot, px
const BEFORE = ITEMS.map((i) => i.id);
const AFTER = ['acoustic', 'jazz', 'f1', 'f2', 'f3', 'f4'];
const REACTIONS = ['🔥', '😂'];

type S = { progress: number; reactions: number; voted: boolean; order: string[] };

const initial: S = { progress: 38, reactions: 0, voted: false, order: BEFORE };
// The still most people see: the vote landed and the row is on top
const poster: S = { progress: 46, reactions: 0, voted: true, order: AFTER };

async function script(a: Act<S>) {
  // The video keeps playing through the whole scene (a long linear transition)
  await a.set({ progress: 46 });
  await a.wait(900);

  a.mark('react');
  await a.set({ reactions: 1 });
  await a.wait(450);
  await a.set({ reactions: 2 });
  await a.wait(1100);

  a.mark('vote');
  // Aim at the thumb, not the count it's about to change
  await a.move({ at: 'vote-acoustic', x: 0.32, y: 0.55 });
  await a.wait(250);
  await a.click();
  await a.set({ voted: true });
  // Press, count roll, then the reorder: result follows the feedback
  await a.wait(600);
  await a.set({ order: AFTER });
  await a.wait(500);
  await a.move({ at: 'rest', x: 0.5, y: 0.5 });

  a.mark('payoff');
  await a.wait(2600);
}

function Queue({ s }: { s: S }) {
  return (
    <div className="nx-queue">
      <div className="nx-queue__head">
        <Text className="nx-queue__title">Up next</Text>
        {/* Empty header surface beside the vote buttons: where the cursor waits */}
        <span className="nx-rest" data-target="rest" />
      </div>
      <div className="nx-queue__list" style={{ height: ITEMS.length * ROW }}>
        {ITEMS.map((item) => {
          const voted = item.id === 'acoustic' && s.voted;
          const votes = item.votes + (voted ? 1 : 0);
          return (
            <div key={item.id} className="nx-slot" style={{ transform: `translateY(${s.order.indexOf(item.id) * ROW}px)` }}>
              <Row
                pad={8}
                className="nx-row"
                lead={<img className="nx-thumb" src={img(item.thumb, 160)} alt="" />}
                title={item.title ? <Text className="nx-row__title">{item.title}</Text> : <Bar w={item.bar} h={7} r={3} tone={3} />}
                subtitle={<Bar w={item.title ? 64 : 52} h={5} r={3} tone={2} />}
              >
                <span
                  className="nx-vote"
                  data-voted={voted || undefined}
                  data-target={item.id === 'acoustic' ? 'vote-acoustic' : undefined}
                  data-cursor="pointer"
                >
                  <ThumbsUp size={14} strokeWidth={2.25} aria-hidden />
                  {/* Filler rows get a filler count: label and value match */}
                  {item.title ? <Count value={votes} className="nx-vote__count" /> : <Bar w={8} h={6} r={3} tone={3} />}
                </span>
              </Row>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Scene({ s, compact }: { s: S; compact: boolean }) {
  const toolbar = (
    <div className="nx-toolbar">
      {!compact && <Facepile names={['Maya Reyes', 'Sam Kim', 'Jo Lin']} size={24} />}
      <Button size="small" icon={<Link2 size={14} aria-hidden />}>Invite</Button>
    </div>
  );
  // Phone column: a second design, not a squeeze. A slim now-playing strip
  // replaces the video so both rows that trade places fit a square crop.
  if (compact) {
    return (
      <Window title="Friday watch party" toolbar={toolbar} className="nx-win" body={{ className: 'nx-body' }}>
        <div className="nx-mini">
          <img className="nx-thumb" src={img('1459749411175-04bf5292ceea', 160)} alt="" />
          <div className="nx-mini__text">
            <Text className="nx-now__title">Live from the front row</Text>
            <div className="nx-progress nx-progress--mini"><span style={{ width: `${s.progress}%` }} /></div>
          </div>
        </div>
        <Queue s={s} />
      </Window>
    );
  }
  return (
    <Window title="Friday watch party" toolbar={toolbar} className="nx-win" body={{ className: 'nx-body' }}>
      <div className="nx-grid">
        <div className="nx-player">
          <div className="nx-video">
            <img src={img('1459749411175-04bf5292ceea', 1100)} alt="" />
            <div className="nx-reactions" aria-hidden>
              {REACTIONS.slice(0, s.reactions).map((e, i) => (
                <span key={i} className="nx-reaction" style={{ left: `${70 + i * 9}%` }}>{e}</span>
              ))}
            </div>
            <div className="nx-progress"><span style={{ width: `${s.progress}%` }} /></div>
          </div>
          <div className="nx-now">
            <div className="nx-now__text">
              <Text className="nx-now__title">Live from the front row</Text>
              <Bar w={110} h={6} r={3} tone={2} />
            </div>
            <div className="nx-react-bar" aria-hidden>
              {['❤️', '🔥', '😂', '👏'].map((e) => <span key={e}>{e}</span>)}
            </div>
          </div>
          <div className="nx-desc" aria-hidden>
            <Bar w={420} h={6} r={3} tone={2} />
            <Bar w={360} h={6} r={3} tone={2} />
          </div>
        </div>
        <Queue s={s} />
      </div>
    </Window>
  );
}

export default function RoomDemo() {
  return (
    <div
      role="img"
      aria-label="A NextUp room: a video plays for everyone in sync, friends send emoji reactions, and an upvote moves Acoustic sessions to the top of the Up next queue."
    >
      <Stage
        width={960}
        height={470}
        compact={{ below: 640, width: 358, height: 336 }}
        initial={initial}
        poster={poster}
        script={script}
        play="once"
        cursor={{ at: { at: 'rest', x: 0.5, y: 0.5 } }}
        accent="#f7941d"
        tokens={{
          '--ss-font': 'var(--font-sans), system-ui, sans-serif',
          '--ss-accent-text': '#a16013',
        }}
        className="nx-demo"
      >
        {(s, _rect, layout) => <Scene s={s} compact={layout === 'compact'} />}
      </Stage>
    </div>
  );
}
