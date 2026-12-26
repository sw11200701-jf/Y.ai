/** A decorative cue only. The actual task name and type always remain visible. */
export default function TaskSymbol({name, agent=false}:{name:string; agent?:boolean}) {
  const kind=/预测|趋势|分析|现金流/.test(name)?'trend'
    :/报销|核对|审核|审阅|核验/.test(name)?'review'
    :/比选|对比|比较|合同|方案/.test(name)?'compare'
    :agent?'assistant':'flow';
  return <span aria-hidden="true" className="task-symbol" data-kind={kind}>
    <svg viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
      {kind==='trend'&&<>
        <path stroke="none" fill="currentColor" opacity=".28" d="M7 27L15 18L21 22L33 10V28Q33 31 30 31H10Q7 31 7 28Z"/>
        <path d="M7 26L14.6 18.8Q15.5 18 16.5 18.8L21 22L32 11"/>
        <path d="M25 11H32V18"/>
      </>}
      {kind==='review'&&<>
        <rect x="10" y="6.5" width="19" height="27" rx="3.5" fill="currentColor" stroke="none"/>
        <path d="M15 13H24M15 17.5H20" stroke="var(--symbol-ink)" strokeWidth="1.8"/>
        <circle cx="26" cy="26" r="7.2" fill="var(--symbol-ink)" strokeWidth="1.6"/>
        <path d="M22.6 26L25 28.3L29.3 23.8" strokeWidth="2"/>
      </>}
      {kind==='compare'&&<>
        <rect x="7.5" y="8.5" width="17" height="23" rx="3.5" fill="currentColor" opacity=".55" stroke="none" transform="rotate(-13 16 20)"/>
        <g transform="rotate(10 24 20)">
          <rect x="16" y="7.5" width="17" height="24" rx="3.5" fill="currentColor" stroke="none"/>
          <path d="M20.5 14.5H28.5M20.5 19H26M20.5 23.5H25" stroke="var(--symbol-ink)" strokeWidth="1.7"/>
        </g>
      </>}
      {kind==='flow'&&<>
        <rect x="15.5" y="6.5" width="9" height="8" rx="2.3" fill="currentColor" stroke="none"/>
        <path d="M20 11V20M10 26V22Q10 20 12 20H28Q30 20 30 22V26"/>
        <rect x="6" y="25" width="9" height="8" rx="2.3" fill="currentColor" stroke="none"/>
        <rect x="25" y="25" width="9" height="8" rx="2.3" fill="currentColor" stroke="none"/>
      </>}
      {kind==='assistant'&&<>
        <path fill="currentColor" stroke="none" d="M17 7Q19 18 29 21Q19 23 17 35Q15 23 5 21Q15 18 17 7Z"/>
        <path d="M29 6V14M25 10H33"/>
      </>}
    </svg>
  </span>;
}
