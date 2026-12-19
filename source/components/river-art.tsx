'use client';

import { type PointerEvent } from 'react';
import { asset } from '../lib/mode';

export function RiverArt() {
  function move(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = event.currentTarget;
    const { left, top, width, height } = el.getBoundingClientRect();
    el.style.setProperty('--dx', ((event.clientX - left) / width - .5) * 19 + 'px');
    el.style.setProperty('--dy', ((event.clientY - top) / height - .5) * 12 + 'px');
  }

  return (
    <figure className="river-art" role="img" aria-label="筷子挑起一碗热腾腾的米粉，背后是江南水乡的白墙、石桥和归燕"
      onPointerMove={move} onPointerLeave={event => {
        event.currentTarget.style.removeProperty('--dx');
        event.currentTarget.style.removeProperty('--dy');
      }}>
      <img className="river-town" src={asset('/art/river.svg')} alt="" width="860" height="620" fetchPriority="high" />
      <svg className="river-air" viewBox="0 0 860 620" aria-hidden="true">
        <g fill="#183931">
          <path className="swallow" d="M53 114Q87 112 103 127Q105 103 142 87Q116 108 118 129L140 137 121 138 132 151 106 138Q85 139 53 114Z" />
          <path className="swallow" d="M132 64Q152 58 167 65Q174 48 201 45Q179 55 178 68L193 75 178 74 185 85 166 73Q146 75 132 64Z" />
          <path className="swallow" d="M93 46Q102 41 113 45Q111 34 132 24L120 46 128 51 119 50 121 56 113 48Z" />
        </g>
        <g fill="none" stroke="#fff9db" strokeLinecap="round">
          <path className="steam" strokeWidth="4" d="M325 288C337 257 281 237 304 198S310 151 305 144"/>
          <path className="steam" strokeWidth="3" d="M348 311C384 253 305 245 341 210"/>
          <path className="steam" strokeWidth="3" d="M534 300Q558 280 536 243T563 163"/>
          <path className="ripple" strokeWidth="3" d="M107 469h51m-17 7h55m-106-1h9m631-51h42m-72 5h38"/>
        </g>
      </svg>
      <img className="river-bowl" src={asset('/art/noodles.svg')} alt="" width="860" height="620" fetchPriority="high" />
    </figure>
  );
}
