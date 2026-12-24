'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Drawer, Input, Modal, Tooltip, type InputRef } from 'antd';
import {
  AppstoreOutlined, ApiOutlined, ArrowRightOutlined, AuditOutlined, BookOutlined, CloudServerOutlined,
  ControlOutlined, DatabaseOutlined, FileTextOutlined, HistoryOutlined, HomeOutlined, KeyOutlined,
  LeftOutlined, LogoutOutlined, MenuFoldOutlined, MenuOutlined, MenuUnfoldOutlined,
  QuestionCircleOutlined, ReloadOutlined, SearchOutlined, SecurityScanOutlined, TeamOutlined, UserOutlined,
} from '@ant-design/icons';
import WorkspaceNavigation from './workspace-navigation';

type Entry = {id:string; title:string; icon:ReactNode; group:string};
type Props = {
  items:Entry[]; selected:string; pageLabel:string; workspace:string; account:string; multi:boolean;
  connected:'ready'|'offline'|'loading'; onNavigate:(id:string)=>void; onIntent:(id:string)=>void;
  refresh:()=>void; logout:()=>void; fullCanvas:boolean; sample:boolean; children:ReactNode;
};
const tasks = ['workbench','agents','data','runs','approvals'];
const tools = ['models','plugins','extensions','platform-access','api-docs'];
const admin = ['accounts','roles','chunker-settings','workspace-logs'];
const order = [...tasks,...tools,...admin];
const icons:Record<string,ReactNode> = {
  workbench:<HomeOutlined/>, agents:<AppstoreOutlined/>, data:<DatabaseOutlined/>, runs:<HistoryOutlined/>,
  approvals:<AuditOutlined/>, plugins:<ApiOutlined/>, extensions:<ControlOutlined/>, models:<CloudServerOutlined/>,
  'api-docs':<BookOutlined/>, 'platform-access':<KeyOutlined/>,accounts:<TeamOutlined/>,roles:<SecurityScanOutlined/>,
  'chunker-settings':<FileTextOutlined/>, 'workspace-logs':<FileTextOutlined/>,
};
const guide:Record<string,string> = {
  workbench:'选择助手，输入要解决的问题或任务。', agents:'创建智能体、编排工作流，或打开项目的运行记录。',
  data:'上传文档到知识库，或导入表格到数据库。', runs:'按项目查历史记录，点开一次运行查看每一步的输入和结果。',
  approvals:'查看需要你处理的申请，核对资料后同意或拒绝。', plugins:'连接外部服务，配置可调用的工具。',
  extensions:'选择主智能体的模型，管理插件和技能。', models:'添加模型服务，检查连接并设置使用范围。',
  'platform-access':'新建 API 密钥，设置可访问的空间、资源和执行权限。',
  'api-docs':'查看接口用法、请求参数和调用示例。', accounts:'管理成员、重置密码或更改自己的登录设置。',
  roles:'按角色分配权限，控制能看到和使用的功能。','chunker-settings':'设置长文档拆分和检索的方式。',
  'workspace-logs':'按时间和操作查询系统日志，排查异常。',
};
const aliases:Record<string,string> = {
  workbench:'首页 聊天 提问 对话', agents:'AI 工作室 智能体 机器人 agent workflow 草稿 工作流项目',
  data:'知识库 数据库 表格 上传文件 导入数据 文档 查询',runs:'历史 报告 查结果 查看结果 运行记录 回放 进度',
  approvals:'审核 同意 签核',models:'大模型 服务商 DeepSeek',extensions:'扩展 插件市场 技能 skill 配置主智能体模型',
  'platform-access':'apikey 令牌 API接入 授权空间',accounts:'密码 账户 用户 成员',roles:'授权 角色权限',
};
const ranked=(id:string)=>order.includes(id)?order.indexOf(id):order.length;
export function YaiBrand({multi=false}:{multi?:boolean}) {
  return <span className="yai-brand"><svg aria-hidden="true" viewBox="0 0 36 36" width="36" height="36">
    <rect width="36" height="36" rx="11" fill="#315BDD"/>
    <path d="M6.8 8h5.8l5.6 8.8-3 4.6z" fill="#B8E4FF"/><path d="M23.7 8h5.8l-9 14.1V28h-5v-7.3z" fill="white"/>
  </svg><span>Yai</span>{multi&&<span className="brand-edition">MultiAgent</span>}</span>;
}
export default function WorkspaceFrame({items,selected,pageLabel,workspace,account,multi,connected,onNavigate,onIntent,refresh,logout,fullCanvas,sample,children}:Props){
  const [collapsed,setCollapsed]=useState(false);
  const [mobile,setMobile]=useState(false);
  const [drawer,setDrawer]=useState(false);
  const [finder,setFinder]=useState(false);
  const [help,setHelp]=useState(false);
  const [query,setQuery]=useState('');
  const [index,setIndex]=useState(0);
  const search=useRef<InputRef>(null);
  const available=items.slice().sort((a,b)=>ranked(a.id)-ranked(b.id)).map(item=>({...item,
    group:tasks.includes(item.id)?'工作空间':tools.includes(item.id)?'工具与接入':'管理设置',icon:icons[item.id]||item.icon,
  }));
  const accountPage=available.some(p=>p.id==='accounts');
  const searchTerm=query.replace(/\s/g,'').toLowerCase();
  const results=available.filter(p=>[p.title,guide[p.id],aliases[p.id]].some(s=>s?.toLowerCase().replace(/\s/g,'').includes(searchTerm)));
  const openSearch=()=>{setQuery('');setIndex(0);setHelp(false);setDrawer(false);setFinder(true);};
  function choose(id:string){setFinder(false);setHelp(false);setDrawer(false);onNavigate(id);}
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 820px)');
    const resize=()=>{setMobile(media.matches);if(!media.matches)setDrawer(false);};
    resize();media.addEventListener('change',resize);
    try{setCollapsed(window.localStorage.getItem('yai.narrowNavigation')==='yes');}catch{}
    function keys(e:KeyboardEvent){
      if(fullCanvas||e.defaultPrevented||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='k')return;
      if(document.querySelector('.ant-modal-wrap:not([style*="display: none"])'))return;
      e.preventDefault();openSearch();
    }
    window.addEventListener('keydown',keys);
    return ()=>{media.removeEventListener('change',resize);window.removeEventListener('keydown',keys);};
  },[fullCanvas]);
  useEffect(()=>{setDrawer(false);setFinder(false);setHelp(false);},[selected]);
  useEffect(()=>{if(finder)document.getElementById('yai-find-'+index)?.scrollIntoView({block:'nearest'});},[index,finder]);
  const toggle=()=>{
    if(mobile){setDrawer(true);return;}
    try{window.localStorage.setItem('yai.narrowNavigation',collapsed?'no':'yes');}catch{}
    setCollapsed(!collapsed);
  };
  if(fullCanvas)return <div className="shell canvas-shell yai-shell"><div className="main">{children}</div></div>;
  const compact=collapsed&&!mobile;
  const navigation=<aside className="sidebar" aria-label="工作空间导航">
    <div className="yai-sidebar-head">
      <button className="brand" type="button" aria-label="Yai 工作台" onClick={()=>choose(available.find(p=>p.id==='workbench')?.id||available[0]?.id||selected)}><YaiBrand multi={multi}/></button>
      {mobile&&<Button type="text" icon={<LeftOutlined/>} aria-label="收起菜单" onClick={()=>setDrawer(false)}/>}
    </div>
    <button type="button" onClick={openSearch} className="yai-search-button" aria-label="查找功能" title="查找功能 (Ctrl + K)">
      <SearchOutlined/><span>查找功能</span><kbd>Ctrl K</kbd>
    </button>
    <WorkspaceNavigation items={available} selected={selected} onIntent={onIntent} onNavigate={choose} compact={compact}/>
    <div className="sidebar-bottom">
      {sample&&<button type="button" className="sample-link" title="场景样例 · 财务分析" onClick={()=>choose('finance-sample')}><BookOutlined/><span>财务分析样例</span></button>}
      <div className="yai-profile">
        <button type="button" disabled={!accountPage} title={account} onClick={()=>choose('accounts')} className="account-button" aria-label={accountPage?'账号与登录 · '+account:account}>
          <span className="yai-avatar" aria-hidden="true">{Array.from(account)[0]?.toUpperCase()||<UserOutlined/>}</span>
          <span className="yai-profile-name">{account}</span>
        </button>
        <Tooltip title="退出登录"><Button type="text" aria-label="退出登录" icon={<LogoutOutlined/>} onClick={logout}/></Tooltip>
      </div>
    </div>
  </aside>;
  const service=connected==='ready'?'服务已连接':connected==='loading'?'检查服务中':'服务连接失败';
  const helpTitle=selected==='workbench'?'从这里开始':pageLabel+'怎么用';
  return <div className={'shell yai-shell'+(compact?' yai-compact':'')} data-section={selected}>
    {mobile?<Drawer rootClassName="yai-mobile-nav" width={276} placement="left" open={drawer} closable={false} onClose={()=>setDrawer(false)} styles={{body:{padding:0}}} destroyOnHidden>{navigation}</Drawer>:navigation}
    <div className="main">
      <header className="topbar">
        <div className="top-trail">
          <Button type="text" aria-label={mobile?'打开菜单':compact?'展开导航':'收起导航'} aria-expanded={mobile?drawer:!compact}
            onClick={toggle} icon={mobile?<MenuOutlined/>:compact?<MenuUnfoldOutlined/>:<MenuFoldOutlined/>}/>
          <span className="top-workspace" title={workspace}>{workspace}</span>
          <span aria-hidden="true" className="top-slash">/</span>
          <strong>{pageLabel}</strong>
        </div>
        <div className="top-right">
          <Button className="yai-quick-find" type="text" icon={<SearchOutlined/>} aria-label="查找功能" onClick={openSearch}/>
          <Tooltip title={service+'，点击刷新'}><button type="button" className={'yai-health '+connected} aria-label="刷新服务状态" onClick={refresh}><i/><span>{service}</span><ReloadOutlined spin={connected==='loading'}/></button></Tooltip>
          <Tooltip title="使用帮助"><Button type="text" aria-label="使用帮助" icon={<QuestionCircleOutlined/>} onClick={()=>setHelp(true)}/></Tooltip>
        </div>
      </header>
      {children}
    </div>
    <Modal title="查找功能" width={540} className="yai-finder" open={finder} onCancel={()=>setFinder(false)}
      afterOpenChange={open=>{if(open)search.current?.focus();}} destroyOnHidden footer={null}>
      <Input ref={search} value={query} onChange={e=>{setQuery(e.target.value);setIndex(0);}} placeholder="试试「上传文件」「查结果」「密码」" aria-label="输入功能名称或要做的事"
        size="large" prefix={<SearchOutlined/>} allowClear role="combobox" aria-expanded aria-controls="yai-results" aria-activedescendant={results[index]?'yai-find-'+index:undefined}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||!results.length)return;
          if(e.key==='Enter'&&results[index]){e.preventDefault();choose(results[index].id);}
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setIndex(x=>(x+(e.key==='ArrowDown'?1:-1)+results.length)%results.length);}
        }}/>
      <div className="yai-results" id="yai-results" role="listbox" aria-label="可用功能">
        {results.map((p,i)=><button key={p.id} type="button" role="option" aria-selected={i===index} id={'yai-find-'+i} onClick={()=>choose(p.id)} onFocus={()=>setIndex(i)} onPointerEnter={()=>onIntent(p.id)}>
          {p.icon}<span><b>{p.title}</b><small>{guide[p.id]}</small></span><ArrowRightOutlined/>
        </button>)}
        {!results.length&&<p className="hint">找不到对应的功能，请换个关键词。</p>}
      </div>
    </Modal>
    <Modal title={helpTitle} width={514} open={help} onCancel={()=>setHelp(false)} footer={null}>
      <div className="yai-help">
        <p>{selected==='workbench'&&multi?'把任务和材料发给主智能体。它会先查找已有项目，有必要时创建私有草稿试跑，发布前由你确认。':guide[selected]||'选择需要处理的项目，查看可执行的操作。'}</p>
        {available.filter(p=>p.id!==selected&&tasks.includes(p.id)).map(item=><button key={item.id} type="button" onClick={()=>choose(item.id)}>{item.icon}<span><b>{item.title}</b><small>{guide[item.id]}</small></span><ArrowRightOutlined/></button>)}
        <Button block onClick={openSearch} icon={<SearchOutlined/>}>查找其他功能</Button>
      </div>
    </Modal>
  </div>;
}
