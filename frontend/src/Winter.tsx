import { memo } from 'react'

// A schematic valley. All points and roads are illustrative, with no geographic scale.
function pines(count: number, y: number, size: number, seed: number) {
  return Array.from({ length: count }, (_, i) => {
    const x = (i + .35 * Math.sin(i * seed)) * 1050 / count
    const height = size * (.45 + .5 * Math.abs(Math.sin(i * seed + 4)))
    const base = y + Math.sin(x / 121 + seed) * 24
    return <use key={i} href="#pine" transform={`translate(${x} ${base}) scale(${height / 100})`} />
  })
}

function Valley({ cover = false }: { cover?: boolean }) {
  return <svg className="winter" aria-hidden="true" viewBox="0 0 1000 600" preserveAspectRatio={cover ? 'xMidYMax slice' : 'none'}>
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stopColor="#101f33" /><stop offset=".45" stopColor="#365673" /><stop offset=".62" stopColor="#db9970" />
      </linearGradient>
      <g id="pine"><path d="M0-100 -17-57 -9-60 -25-30 -13-34 -32-5 -3-9 -3 0H3V-9L32-5 13-34 25-30 9-60 17-57Z" /></g>
      <g id="lodge">
        <path fill="#13273c" d="M0 0v-41l28-24h55l22 24V0Z"/>
        <path fill="#31485e" d="M0 0v-41l28-24 26 24V0"/>
        <path fill="#acc4d7" d="M-6-40 27-70H85l27 30H52L27-63 2-40Z"/>
        <path fill="#557390" d="M34-64h49l21 20H56Z"/>
        <path fill="#14263b" d="M65-56v-25h10v25"/>
        <path fill="#ffd28a" d="M10-32h10v13H10zM32-32h10v13H32zM62-32h10v13H62zM85-32h10v13H85zM23-49h8v8h-8z"/>
        <path stroke="#1b3046" d="M6-26h40m12 0h40"/>
      </g>
    </defs>
    <path fill="url(#sky)" d="M0 0H1000V600H0Z"/>
    <circle cx="763" cy="163" r="52" fill="#ffcf84"/>
    <path fill="#54708b" d="M0 225 103 147 187 220 300 149 445 262 577 188 627 210 709 150 800 214 906 109 1000 194V400H0Z"/>
    <path fill="#a3bacc" d="M672 181 709 150 784 202 710 169 717 192 699 170ZM799 215 906 109 992 189 940 159 919 156 901 129 888 176 875 167 841 199 851 175Z"/>
    <path fill="#2e4864" d="M0 271 105 189 166 214 263 109 288 128 314 111 459 260 519 224 558 236 626 185 786 308 916 235 1000 270V410H0Z"/>
    <path fill="#86a2bb" d="M166 214 263 109 288 128 314 111 417 217 333 162 348 195 301 152 284 156 270 137 239 206 245 159 201 204 206 190ZM527 260 626 185 724 260 655 224 667 251 628 209 598 242 601 225Z"/>
    <path fill="#1c354e" d="M0 217Q182 240 370 310T733 288Q856 266 1000 206V600H0Z"/>
    <g fill="#213b54">{pines(91,324,62,3.7)}</g>
    <path fill="#54718b" d="M0 314Q203 313 376 350T746 346L1000 285V600H0Z"/>
    <g fill="#142b42">{pines(51,390,103,7.4)}</g>
    <path fill="#829fb8" d="M0 379Q222 360 424 406T1000 363V600H0Z"/>
    <g><use href="#lodge" transform="translate(302 412) scale(.71)"/><use href="#lodge" transform="translate(696 401) scale(.85)"/><use href="#lodge" transform="translate(776 420) scale(1.23)"/></g>
    <path fill="#456480" d="M0 400Q242 422 406 441T1000 405V600H0Z"/>
    <path fill="#a1bbd0" d="M0 495Q238 412 512 446T1000 418V600H0Z"/>
    {cover && <>
      <path fill="#4a6279" d="M110 600Q235 511 575 484T833 416Q956 480 654 510T346 600Z"/>
      <g transform="translate(432 513) rotate(-7)">
        <path fill="#ffda91" opacity=".52" d="M178-21 321-4 182-9Z"/>
        <path fill="#ecab46" d="M0-90h114v79H0z"/>
        <path fill="#e7eef0" d="M115-68h37l29 32v25h-66Z"/>
        <path fill="#172c42" d="M124-62h24l21 26h-45Z"/>
        <path stroke="#182e42" strokeWidth="7" d="M39-49h37m-18-19v38"/>
        <path stroke="#173049" strokeWidth="8" d="M-3-11h189"/>
        <path stroke="#fff1b8" strokeWidth="8" d="M170-24h11"/>
        {[30,148].map(x=><circle key={x} cx={x} cy="-11" r="11" fill="#61758c" stroke="#112237" strokeWidth="8"/>)}
      </g>
    </>}
    <path fill="#183149" d="M0 443Q310 623 587 569T1000 479V600H0Z"/>
    <g fill="#102237">{pines(18,575,130,4.1)}<use href="#pine" transform="translate(124 539) scale(2.5)"/><use href="#pine" transform="translate(930 530) scale(2.2)"/></g>
    <path fill="#102237" d="M0 498Q281 615 693 559L1000 521V600H0Z"/>
    {Array.from({length: 105}, (_, i) => <circle key={i} cx={(i * 773) % 997} cy={(i * i * 13) % 539} r={i % 3 * .65 + .65} fill="#eff6ff" opacity=".6"/>)}
  </svg>
}

export const Winter = memo(Valley)
