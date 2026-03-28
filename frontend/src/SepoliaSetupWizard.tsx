import React, { useMemo, useState } from "react";
import { ethers } from "ethers";

import testTokenArtifact from "../../artifacts/contracts/TestToken.sol/TestToken.json";
import simpleAmmArtifact from "../../artifacts/contracts/SimpleAMM.sol/SimpleAMM.json";
import uniswapV2FactoryArtifact from "../../artifacts/contracts/UniswapV2Factory.sol/UniswapV2Factory.json";

const TEST_TOKEN_ABI = testTokenArtifact.abi as any[];
const TEST_TOKEN_BYTECODE = testTokenArtifact.bytecode as string;
const SIMPLE_AMM_ABI = simpleAmmArtifact.abi as any[];
const SIMPLE_AMM_BYTECODE = simpleAmmArtifact.bytecode as string;
const FACTORY_ABI = uniswapV2FactoryArtifact.abi as any[];
const FACTORY_BYTECODE = uniswapV2FactoryArtifact.bytecode as string;

const ERC20_MIN_ABI = [
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
];

const PAIR_ABI = [
  "function addLiquidity(uint256 token0AmountDesired, uint256 token1AmountDesired, uint256 deadline) returns (uint256)",
];

function isValidAddress(addr: string) {
  try { return ethers.getAddress(addr); } catch { return null; }
}
function shortAddr(addr: string) {
  if (!addr) return "";
  return addr.slice(0, 8) + "..." + addr.slice(-6);
}
function deadlineFromNow(minutes: number) {
  return Math.floor(Date.now() / 1000) + Math.floor(minutes * 60);
}

type Mode = "simple" | "uniswap";

export default function SepoliaSetupWizard({
  provider, signer, account, setBusy, setMessage, setError, onDeployed,
}: {
  provider: ethers.BrowserProvider | null;
  signer: ethers.Signer | null;
  account: string;
  setBusy: (v: boolean) => void;
  setMessage: (s: string) => void;
  setError: (s: string) => void;
  onDeployed: (res: { tokenAddr: string; ammAddr: string }) => void;
}) {
  const [mode, setMode] = useState<Mode>("simple");
  const [busyLocal, setBusyLocal] = useState(false);

  // SimpleAMM state
  const [s_tokenName, setS_tokenName] = useState("TestToken");
  const [s_tokenSymbol, setS_tokenSymbol] = useState("TEST");
  const [s_mintAmount, setS_mintAmount] = useState("1000");
  const [s_tokenAddr, setS_tokenAddr] = useState("");
  const [s_tokenDecimals, setS_tokenDecimals] = useState(18);
  const [s_tokenSymShown, setS_tokenSymShown] = useState("TEST");
  const [s_balance, setS_balance] = useState<bigint>(0n);
  const [s_ammAddr, setS_ammAddr] = useState("");
  const [s_ethSeed, setS_ethSeed] = useState("0.5");
  const [s_tokenSeed, setS_tokenSeed] = useState("500");
  const [s_deadlineMin, setS_deadlineMin] = useState(20);

  // UniswapV2 state
  const [u_token0Name, setU_token0Name] = useState("TokenA");
  const [u_token0Symbol, setU_token0Symbol] = useState("TKA");
  const [u_token1Name, setU_token1Name] = useState("TokenB");
  const [u_token1Symbol, setU_token1Symbol] = useState("TKB");
  const [u_mintAmount0, setU_mintAmount0] = useState("1000");
  const [u_mintAmount1, setU_mintAmount1] = useState("1000");
  const [u_token0Addr, setU_token0Addr] = useState("");
  const [u_token1Addr, setU_token1Addr] = useState("");
  const [u_token0Dec, setU_token0Dec] = useState(18);
  const [u_token1Dec, setU_token1Dec] = useState(18);
  const [u_token0Sym, setU_token0Sym] = useState("TKA");
  const [u_token1Sym, setU_token1Sym] = useState("TKB");
  const [u_balance0, setU_balance0] = useState<bigint>(0n);
  const [u_balance1, setU_balance1] = useState<bigint>(0n);
  const [u_factoryAddr, setU_factoryAddr] = useState("");
  const [u_pairAddr, setU_pairAddr] = useState("");
  const [u_seed0, setU_seed0] = useState("100");
  const [u_seed1, setU_seed1] = useState("100");
  const [u_deadlineMin, setU_deadlineMin] = useState(20);

  const connected = !!provider && !!signer && !!account;
  const s_tokenValid = useMemo(() => !!s_tokenAddr && !!isValidAddress(s_tokenAddr), [s_tokenAddr]);
  const s_ammValid = useMemo(() => !!s_ammAddr && !!isValidAddress(s_ammAddr), [s_ammAddr]);
  const u_token0Valid = useMemo(() => !!u_token0Addr && !!isValidAddress(u_token0Addr), [u_token0Addr]);
  const u_token1Valid = useMemo(() => !!u_token1Addr && !!isValidAddress(u_token1Addr), [u_token1Addr]);
  const u_factoryValid = useMemo(() => !!u_factoryAddr && !!isValidAddress(u_factoryAddr), [u_factoryAddr]);

  const switchToSepolia = async () => {
    if (!window.ethereum) throw new Error("未检测到 MetaMask");
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
  };

  const withBusy = async (fn: () => Promise<void>) => {
    setError(""); setMessage(""); setBusy(true); setBusyLocal(true);
    try { await fn(); } catch (e: any) { setError(e?.message ?? String(e)); }
    finally { setBusy(false); setBusyLocal(false); }
  };

  // -- SimpleAMM ops --
  const loadSimpleMeta = async (addr: string) => {
    if (!provider) return;
    const t = new ethers.Contract(addr, ERC20_MIN_ABI, provider);
    const [d, sym, bal] = await Promise.all([t.decimals(), t.symbol(), t.balanceOf(account)]);
    setS_tokenDecimals(Number(d)); setS_tokenSymShown(sym); setS_balance(bal);
  };
  const deploySimpleToken = () => withBusy(async () => {
    if (!signer) throw new Error("请先连接钱包");
    await switchToSepolia();
    const f = new ethers.ContractFactory(TEST_TOKEN_ABI, TEST_TOKEN_BYTECODE, signer);
    const c = await f.deploy(s_tokenName, s_tokenSymbol);
    await c.waitForDeployment();
    const addr = await c.getAddress();
    setS_tokenAddr(addr); await loadSimpleMeta(addr);
    setMessage("TestToken 部署成功：" + addr);
  });
  const mintSimpleToken = () => withBusy(async () => {
    if (!signer || !s_tokenValid) throw new Error("请先部署 Token");
    await switchToSepolia();
    const token = new ethers.Contract(s_tokenAddr, TEST_TOKEN_ABI, signer);
    const tx = await token.mint(account, ethers.parseUnits(s_mintAmount || "0", s_tokenDecimals));
    await tx.wait(); await loadSimpleMeta(s_tokenAddr);
    setMessage("mint 成功！");
  });
  const deploySimpleAmm = () => withBusy(async () => {
    if (!signer || !s_tokenValid) throw new Error("请先部署 TestToken");
    await switchToSepolia();
    const f = new ethers.ContractFactory(SIMPLE_AMM_ABI, SIMPLE_AMM_BYTECODE, signer);
    const c = await f.deploy(s_tokenAddr);
    await c.waitForDeployment();
    const addr = await c.getAddress();
    setS_ammAddr(addr); setMessage("SimpleAMM 部署成功：" + addr);
  });
  const addSimpleLiquidity = () => withBusy(async () => {
    if (!signer || !s_tokenValid || !s_ammValid) throw new Error("请先完成 Token + AMM 部署");
    await switchToSepolia();
    const token = new ethers.Contract(s_tokenAddr, ERC20_MIN_ABI, signer);
    const amm = new ethers.Contract(s_ammAddr, SIMPLE_AMM_ABI, signer);
    const ethWei = ethers.parseUnits(s_ethSeed || "0", 18);
    const tokenWei = ethers.parseUnits(s_tokenSeed || "0", s_tokenDecimals);
    if (ethWei <= 0n) throw new Error("ethSeed 必须 > 0");
    if (tokenWei <= 0n) throw new Error("tokenSeed 必须 > 0");
    const allow: bigint = await token.allowance(account, s_ammAddr);
    if (allow < tokenWei) { const tx1 = await token.approve(s_ammAddr, tokenWei); await tx1.wait(); }
    const tx = await amm.addLiquidity(tokenWei, deadlineFromNow(s_deadlineMin), { value: ethWei });
    await tx.wait();
    setMessage("添加流动性成功！已把地址填回 SimpleAMM Tab");
    onDeployed({ tokenAddr: s_tokenAddr, ammAddr: s_ammAddr });
  });

  // -- UniswapV2 ops --
  const loadUniMeta = async (addr: string, which: 0 | 1) => {
    if (!provider) return;
    const t = new ethers.Contract(addr, ERC20_MIN_ABI, provider);
    const [d, sym, bal] = await Promise.all([t.decimals(), t.symbol(), t.balanceOf(account)]);
    if (which === 0) { setU_token0Dec(Number(d)); setU_token0Sym(sym); setU_balance0(bal); }
    else { setU_token1Dec(Number(d)); setU_token1Sym(sym); setU_balance1(bal); }
  };
  const deployUniToken0 = () => withBusy(async () => {
    if (!signer) throw new Error('请先连接钱包');
    await switchToSepolia();
    const f = new ethers.ContractFactory(TEST_TOKEN_ABI, TEST_TOKEN_BYTECODE, signer);
    const c = await f.deploy(u_token0Name, u_token0Symbol);
    await c.waitForDeployment();
    const addr = await c.getAddress();
    setU_token0Addr(addr); await loadUniMeta(addr, 0);
    setMessage('Token0 (' + u_token0Symbol + ') 部署成功：' + addr);
  });
  const deployUniToken1 = () => withBusy(async () => {
    if (!signer) throw new Error('请先连接钱包');
    await switchToSepolia();
    const f = new ethers.ContractFactory(TEST_TOKEN_ABI, TEST_TOKEN_BYTECODE, signer);
    const c = await f.deploy(u_token1Name, u_token1Symbol);
    await c.waitForDeployment();
    const addr = await c.getAddress();
    setU_token1Addr(addr); await loadUniMeta(addr, 1);
    setMessage('Token1 (' + u_token1Symbol + ') 部署成功：' + addr);
  });
  const mintUniToken0 = () => withBusy(async () => {
    if (!signer || !u_token0Valid) throw new Error('请先部署 Token0');
    await switchToSepolia();
    const token = new ethers.Contract(u_token0Addr, TEST_TOKEN_ABI, signer);
    const tx = await token.mint(account, ethers.parseUnits(u_mintAmount0 || '0', u_token0Dec));
    await tx.wait(); await loadUniMeta(u_token0Addr, 0);
    setMessage('mint ' + u_token0Sym + ' 成功！');
  });
  const mintUniToken1 = () => withBusy(async () => {
    if (!signer || !u_token1Valid) throw new Error('请先部署 Token1');
    await switchToSepolia();
    const token = new ethers.Contract(u_token1Addr, TEST_TOKEN_ABI, signer);
    const tx = await token.mint(account, ethers.parseUnits(u_mintAmount1 || '0', u_token1Dec));
    await tx.wait(); await loadUniMeta(u_token1Addr, 1);
    setMessage('mint ' + u_token1Sym + ' 成功！');
  });
  const deployFactory = () => withBusy(async () => {
    if (!signer) throw new Error('请先连接钱包');
    await switchToSepolia();
    const f = new ethers.ContractFactory(FACTORY_ABI, FACTORY_BYTECODE, signer);
    const c = await f.deploy();
    await c.waitForDeployment();
    const addr = await c.getAddress();
    setU_factoryAddr(addr);
    setMessage('UniswapV2Factory 部署成功：' + addr);
  });
  const createPair = () => withBusy(async () => {
    if (!signer || !u_factoryValid || !u_token0Valid || !u_token1Valid)
      throw new Error('请先部署 Factory 和两个 Token');
    await switchToSepolia();
    const factory = new ethers.Contract(u_factoryAddr, FACTORY_ABI, signer);
    const existing: string = await factory.findPair(u_token0Addr, u_token1Addr);
    if (existing !== ethers.ZeroAddress) {
      setU_pairAddr(existing);
      setMessage('Pair 已存在：' + existing);
      return;
    }
    const tx = await factory.createPair(u_token0Addr, u_token1Addr);
    await tx.wait();
    const pairAddr: string = await factory.findPair(u_token0Addr, u_token1Addr);
    setU_pairAddr(pairAddr);
    setMessage('createPair 成功：' + pairAddr);
  });
  const addUniLiquidity = () => withBusy(async () => {
    if (!signer || !u_token0Valid || !u_token1Valid || !u_pairAddr)
      throw new Error('请先创建 Pair');
    await switchToSepolia();
    const token0 = new ethers.Contract(u_token0Addr, ERC20_MIN_ABI, signer);
    const token1 = new ethers.Contract(u_token1Addr, ERC20_MIN_ABI, signer);
    const pair = new ethers.Contract(u_pairAddr, PAIR_ABI, signer);
    const a0 = ethers.parseUnits(u_seed0 || '0', u_token0Dec);
    const a1 = ethers.parseUnits(u_seed1 || '0', u_token1Dec);
    if (a0 <= 0n || a1 <= 0n) throw new Error('两个 seed 都必须 > 0');
    const allow0: bigint = await token0.allowance(account, u_pairAddr);
    if (allow0 < a0) { const tx = await token0.approve(u_pairAddr, a0); await tx.wait(); }
    const allow1: bigint = await token1.allowance(account, u_pairAddr);
    if (allow1 < a1) { const tx = await token1.approve(u_pairAddr, a1); await tx.wait(); }
    const tx = await pair.addLiquidity(a0, a1, deadlineFromNow(u_deadlineMin));
    await tx.wait();
    setMessage('UniswapV2Pair 添加流动性成功！请切到 UniswapV2Pair Tab 填入地址开始测试。');
  });
  // -- render --
  return (
    <div className="card col12">
      <div className="cardHeader">
        <h3 className="cardTitle">Sepolia 初始化向导</h3>
      </div>
      <div className="cardBody">
        {!connected ? <div className="alert">请先在顶部点击「连接钱包」并切到 Sepolia 网络。</div> : null}
        <div className="tabs" style={{ marginBottom: 16 }}>
          <div className={`tab ${mode === "simple" ? "active" : ""}`} onClick={() => setMode("simple")}>SimpleAMM 流程</div>
          <div className={`tab ${mode === "uniswap" ? "active" : ""}`} onClick={() => setMode("uniswap")}>UniswapV2Pair 流程</div>
        </div>
        {mode === "simple" ? (
          <div className="grid">
            <div className="card col6">
              <div className="cardHeader"><h3 className="cardTitle">1. 部署 TestToken</h3></div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm"><label>name</label><input value={s_tokenName} onChange={e => setS_tokenName(e.target.value)} /></div>
                  <div className="field sm"><label>symbol</label><input value={s_tokenSymbol} onChange={e => setS_tokenSymbol(e.target.value)} /></div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary" disabled={!connected || busyLocal} onClick={deploySimpleToken}>部署 TestToken</button>
                </div>
                {s_tokenAddr ? <div className="hint" style={{ marginTop: 8 }}>地址：{shortAddr(s_tokenAddr)}<br/>余额：{s_balance.toString()} ({s_tokenSymShown})</div> : null}
              </div>
            </div>
            <div className="card col6">
              <div className="cardHeader"><h3 className="cardTitle">2. Mint Token</h3></div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm"><label>mint amount</label><input value={s_mintAmount} onChange={e => setS_mintAmount(e.target.value)} /></div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn good" disabled={!connected || !s_tokenValid || busyLocal} onClick={mintSimpleToken}>mint 给我</button>
                </div>
                {s_tokenValid ? <div className="hint" style={{ marginTop: 8 }}>当前余额：{s_balance.toString()} {s_tokenSymShown}</div> : null}
              </div>
            </div>
            <div className="card col6">
              <div className="cardHeader"><h3 className="cardTitle">3. 部署 SimpleAMM</h3></div>
              <div className="cardBody">
                <div className="hint">构造函数传入 Token 地址，自动使用上一步部署的 TestToken。</div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary" disabled={!connected || !s_tokenValid || busyLocal} onClick={deploySimpleAmm}>部署 SimpleAMM</button>
                </div>
                {s_ammAddr ? <div className="hint" style={{ marginTop: 8 }}>地址：{shortAddr(s_ammAddr)}</div> : null}
              </div>
            </div>
            <div className="card col6">
              <div className="cardHeader"><h3 className="cardTitle">4. 添加流动性（种子池）</h3></div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm"><label>ETH 数量</label><input value={s_ethSeed} onChange={e => setS_ethSeed(e.target.value)} /></div>
                  <div className="field sm"><label>{s_tokenSymShown} 数量</label><input value={s_tokenSeed} onChange={e => setS_tokenSeed(e.target.value)} /></div>
                  <div className="field xs"><label>deadline (min)</label><input value={s_deadlineMin} onChange={e => setS_deadlineMin(Number(e.target.value))} /></div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn good" disabled={!connected || !s_tokenValid || !s_ammValid || busyLocal} onClick={addSimpleLiquidity}>addLiquidity</button>
                </div>
                <div className="hint" style={{ marginTop: 8 }}>成功后自动把地址填回 SimpleAMM Tab。</div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid">
            <div className="card col6">
              <div className="cardHeader"><h3 className="cardTitle">1. 部署 Token0</h3></div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm"><label>name</label><input value={u_token0Name} onChange={e => setU_token0Name(e.target.value)} /></div>
                  <div className="field sm"><label>symbol</label><input value={u_token0Symbol} onChange={e => setU_token0Symbol(e.target.value)} /></div>
                  <div className="field xs"><label>mint amount</label><input value={u_mintAmount0} onChange={e => setU_mintAmount0(e.target.value)} /></div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary" disabled={!connected || busyLocal} onClick={deployUniToken0}>部署 Token0</button>
                  <button className="btn good" disabled={!connected || !u_token0Valid || busyLocal} onClick={mintUniToken0}>mint 给我</button>
                </div>
                {u_token0Addr ? <div className="hint" style={{ marginTop: 8 }}>地址：{shortAddr(u_token0Addr)}<br/>余额：{u_balance0.toString()} ({u_token0Sym})</div> : null}
              </div>
            </div>
            <div className="card col6">
              <div className="cardHeader"><h3 className="cardTitle">2. 部署 Token1</h3></div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm"><label>name</label><input value={u_token1Name} onChange={e => setU_token1Name(e.target.value)} /></div>
                  <div className="field sm"><label>symbol</label><input value={u_token1Symbol} onChange={e => setU_token1Symbol(e.target.value)} /></div>
                  <div className="field xs"><label>mint amount</label><input value={u_mintAmount1} onChange={e => setU_mintAmount1(e.target.value)} /></div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary" disabled={!connected || busyLocal} onClick={deployUniToken1}>部署 Token1</button>
                  <button className="btn good" disabled={!connected || !u_token1Valid || busyLocal} onClick={mintUniToken1}>mint 给我</button>
                </div>
                {u_token1Addr ? <div className="hint" style={{ marginTop: 8 }}>地址：{shortAddr(u_token1Addr)}<br/>余额：{u_balance1.toString()} ({u_token1Sym})</div> : null}
              </div>
            </div>
            <div className="card col6">
              <div className="cardHeader"><h3 className="cardTitle">3. 部署 UniswapV2Factory</h3></div>
              <div className="cardBody">
                <div className="hint">Factory 无构造参数，直接部署即可。</div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary" disabled={!connected || busyLocal} onClick={deployFactory}>部署 Factory</button>
                </div>
                {u_factoryAddr ? <div className="hint" style={{ marginTop: 8 }}>地址：{shortAddr(u_factoryAddr)}</div> : null}
              </div>
            </div>
            <div className="card col6">
              <div className="cardHeader"><h3 className="cardTitle">4. 创建交易对 Pair</h3></div>
              <div className="cardBody">
                <div className="hint">使用 Factory.createPair(token0, token1)，若 Pair 已存在则直接加载。</div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary" disabled={!connected || !u_factoryValid || !u_token0Valid || !u_token1Valid || busyLocal} onClick={createPair}>createPair</button>
                </div>
                {u_pairAddr ? <div className="hint" style={{ marginTop: 8 }}>Pair 地址：{shortAddr(u_pairAddr)}</div> : null}
              </div>
            </div>
            <div className="card col12">
              <div className="cardHeader"><h3 className="cardTitle">5. 添加流动性（种子池）</h3></div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm"><label>{u_token0Sym} 数量</label><input value={u_seed0} onChange={e => setU_seed0(e.target.value)} /></div>
                  <div className="field sm"><label>{u_token1Sym} 数量</label><input value={u_seed1} onChange={e => setU_seed1(e.target.value)} /></div>
                  <div className="field xs"><label>deadline (min)</label><input value={u_deadlineMin} onChange={e => setU_deadlineMin(Number(e.target.value))} /></div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn good" disabled={!connected || !u_token0Valid || !u_token1Valid || !u_pairAddr || busyLocal} onClick={addUniLiquidity}>addLiquidity</button>
                </div>
                <div className="hint" style={{ marginTop: 8 }}>成功后切到 UniswapV2Pair Tab，把 Factory、Token0、Token1 地址填入即可开始测试。</div>
                {u_factoryAddr || u_token0Addr || u_token1Addr ? (
                  <div className="hint" style={{ marginTop: 8, fontFamily: 'monospace' }}>
                    {u_factoryAddr ? <div>Factory: {u_factoryAddr}</div> : null}
                    {u_token0Addr ? <div>Token0 ({u_token0Sym}): {u_token0Addr}</div> : null}
                    {u_token1Addr ? <div>Token1 ({u_token1Sym}): {u_token1Addr}</div> : null}
                    {u_pairAddr ? <div>Pair: {u_pairAddr}</div> : null}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}