import React, { useEffect, useMemo, useState } from "react";
import { ethers, formatUnits, parseUnits } from "ethers";

import simpleAmmArtifact from "../../artifacts/contracts/SimpleAMM.sol/SimpleAMM.json";
import uniswapV2FactoryArtifact from "../../artifacts/contracts/UniswapV2Factory.sol/UniswapV2Factory.json";
import uniswapV2PairArtifact from "../../artifacts/contracts/UniswapV2Pair.sol/UniswapV2Pair.json";

import "./styles.css";
import SepoliaSetupWizard from "./SepoliaSetupWizard";

const SIMPLE_AMM_ABI = simpleAmmArtifact.abi as any[];
const UNISWAP_V2_FACTORY_ABI = uniswapV2FactoryArtifact.abi as any[];
const UNISWAP_V2_PAIR_ABI = uniswapV2PairArtifact.abi as any[];

const ERC20_ABI = [
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function transfer(address to, uint256 value) returns (bool)",
];

declare global {
  interface Window {
    ethereum?: any;
  }
}

function isValidAddress(addr: string) {
  try {
    return ethers.getAddress(addr);
  } catch {
    return null;
  }
}

function safeBigInt(value: string | number | bigint | undefined | null): bigint {
  if (value === undefined || value === null) return 0n;
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  if (!value) return 0n;
  return BigInt(value);
}

function formatTokenAmount(value: bigint, decimals: number, maxFraction = 8) {
  if (!Number.isFinite(decimals)) return value.toString();
  const s = formatUnits(value, decimals);
  if (!maxFraction) return s;
  if (!s.includes(".")) return s;
  const [i, f] = s.split(".");
  return `${i}.${f.slice(0, maxFraction)}`;
}

// BigInt integer sqrt (floor), 用于 liquidity 的 Math.sqrt 跟合约保持一致
function isqrt(n: bigint): bigint {
  if (n < 0n) throw new Error("sqrt of negative");
  if (n < 2n) return n;
  let x0 = n;
  let x1 = (n + 1n) / 2n;
  while (x1 < x0) {
    x0 = x1;
    x1 = (n / x1 + x1) / 2n;
  }
  return x0;
}

function minOutFromSlippage(amountOutExpected: bigint, slippagePct: number) {
  // slippagePct: 例如 0.5 表示 0.5%
  const bps = Math.floor(slippagePct * 100); // 1% => 100 bps
  const factor = BigInt(10000 - bps);
  return (amountOutExpected * factor) / 10000n;
}

function deadlineFromNow(minutes: number) {
  const now = Math.floor(Date.now() / 1000);
  return now + Math.floor(minutes * 60);
}

function getAmountInFromAmountOut(
  amountOut: bigint,
  reserveIn: bigint,
  reserveOut: bigint,
  feeBps: bigint,
): bigint {
  // 反解 getAmountOut(amountIn): amountIn = (reserveIn*amountOut*10000)/((reserveOut-amountOut)*(10000-feeBps)) + 1
  if (amountOut <= 0n) throw new Error("amountOut <= 0");
  if (reserveIn <= 0n || reserveOut <= 0n) throw new Error("NO_LIQ");
  if (amountOut >= reserveOut) throw new Error("INSUFFICIENT_LIQUIDITY");
  const numerator = reserveIn * amountOut * 10000n;
  const denominator = (reserveOut - amountOut) * (10000n - feeBps);
  return numerator / denominator + 1n;
}

type Tab = "simple" | "uniswap" | "setup";

export default function App() {
  const [tab, setTab] = useState<Tab>("simple");

  const [account, setAccount] = useState<string>("");
  const [chainId, setChainId] = useState<number | null>(null);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [signer, setSigner] = useState<ethers.Signer | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>("");
  const [error, setError] = useState<string>("");

  const [simplePrefill, setSimplePrefill] = useState<{ ammAddr: string; tokenAddr: string } | null>(null);

  const connect = async () => {
    setError("");
    setMessage("");
    try {
      if (!window.ethereum) throw new Error("未检测到 MetaMask/ethereum provider");
      setBusy(true);
      const eth = window.ethereum;
      await eth.request({ method: "eth_requestAccounts" });
      const p = new ethers.BrowserProvider(eth);
      const s = await p.getSigner();
      const addr = await s.getAddress();
      const net = await p.getNetwork();
      setProvider(p);
      setSigner(s);
      setAccount(addr);
      setChainId(Number(net.chainId));
      setMessage(`已连接: ${addr}`);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const connected = !!provider && !!signer && !!account;

  return (
    <div className="container">
      <div className="topbar">
        <div className="brand">
          <div className="logo" />
          <div>
            <h1>AMM 交互前端</h1>
            <div className="subtitle">React + Ethers 调用你的 Solidity 合约</div>
          </div>
        </div>
        <div className="row">
          <div className="pill">
            {chainId ? `ChainId: ${chainId}` : "未选择网络"}
          </div>
          <div className="pill">{account ? `地址: ${account}` : "未连接钱包"}</div>
          {connected ? (
            <button
              className="btn"
              onClick={() => {
                setAccount("");
                setChainId(null);
                setProvider(null);
                setSigner(null);
              }}
            >
              清空
            </button>
          ) : (
            <button className="btn primary" disabled={busy} onClick={connect}>
              {busy ? "连接中..." : "连接钱包"}
            </button>
          )}
        </div>
      </div>

      {error ? <div className="alert" style={{ marginTop: 14 }}>{error}</div> : null}
      {message ? (
        <div className="card success" style={{ marginTop: 14 }}>
          <div className="cardBody">{message}</div>
        </div>
      ) : null}

      <div className="tabs" style={{ marginTop: 14 }}>
        <div className={`tab ${tab === "simple" ? "active" : ""}`} onClick={() => setTab("simple")}>
          SimpleAMM
        </div>
        <div className={`tab ${tab === "uniswap" ? "active" : ""}`} onClick={() => setTab("uniswap")}>
          UniswapV2Pair
        </div>
        <div className={`tab ${tab === "setup" ? "active" : ""}`} onClick={() => setTab("setup")}>
          Sepolia 初始化向导
        </div>
      </div>

      <div className="grid">
        {tab === "setup" ? (
          <SepoliaSetupWizard
            provider={provider}
            signer={signer}
            account={account}
            setBusy={setBusy}
            setMessage={setMessage}
            setError={setError}
            onDeployed={(res: { tokenAddr: string; ammAddr: string }) => {
              setSimplePrefill({ ammAddr: res.ammAddr, tokenAddr: res.tokenAddr });
              setTab("simple");
            }}
          />
        ) : tab === "simple" ? (
          <SimpleAMMPanel
            provider={provider}
            signer={signer}
            account={account}
            setBusy={setBusy}
            setMessage={setMessage}
            setError={setError}
            initialAmmAddr={simplePrefill?.ammAddr ?? ""}
            initialTokenAddr={simplePrefill?.tokenAddr ?? ""}
          />
        ) : (
          <UniswapV2Panel
            provider={provider}
            signer={signer}
            account={account}
            setBusy={setBusy}
            setMessage={setMessage}
            setError={setError}
          />
        )}
      </div>
    </div>
  );
}

function SimpleAMMPanel({
  provider,
  signer,
  account,
  setBusy,
  setMessage,
  setError,
  initialAmmAddr,
  initialTokenAddr,
}: {
  provider: ethers.BrowserProvider | null;
  signer: ethers.Signer | null;
  account: string;
  setBusy: (v: boolean) => void;
  setMessage: (s: string) => void;
  setError: (s: string) => void;
  initialAmmAddr?: string;
  initialTokenAddr?: string;
}) {
  const [ammAddrInput, setAmmAddrInput] = useState("");
  const [tokenAddrInput, setTokenAddrInput] = useState("");

  const [ammAddr, setAmmAddr] = useState("");
  const [tokenAddr, setTokenAddr] = useState("");

  const [tokenSymbol, setTokenSymbol] = useState("TOKEN");
  const [tokenDecimals, setTokenDecimals] = useState<number>(18);

  const [reserveEth, setReserveEth] = useState<bigint>(0n);
  const [reserveToken, setReserveToken] = useState<bigint>(0n);
  const [totalLiquidity, setTotalLiquidity] = useState<bigint>(0n);
  const [feeBps, setFeeBps] = useState<bigint>(30n);
  const [userLiquidity, setUserLiquidity] = useState<bigint>(0n);
  const [userShareBps, setUserShareBps] = useState<bigint>(0n);
  const [userAssetsEth, setUserAssetsEth] = useState<bigint>(0n);
  const [userAssetsToken, setUserAssetsToken] = useState<bigint>(0n);

  const [ethIn, setEthIn] = useState("0.1");
  const [tokenDesired, setTokenDesired] = useState("5");
  const [liquidityIn, setLiquidityIn] = useState("0");
  const [minOutSlippage, setMinOutSlippage] = useState(0.5); // %
  const [swapDeadlineMinutes, setSwapDeadlineMinutes] = useState(20);

  const [swapEthIn, setSwapEthIn] = useState("0.1");
  const [swapTokenIn, setSwapTokenIn] = useState("10");
  const [swapMinOutPreview, setSwapMinOutPreview] = useState<string>("");
  const [swapOutPreview, setSwapOutPreview] = useState<string>("");

  const [tokenBalance, setTokenBalance] = useState<bigint>(0n);
  const [ethBalance, setEthBalance] = useState<bigint>(0n);
  const [allowance, setAllowance] = useState<bigint>(0n);

  const valid = useMemo(() => {
    const a = isValidAddress(ammAddr);
    const t = isValidAddress(tokenAddr);
    return !!a && !!t;
  }, [ammAddr, tokenAddr]);

  const connected = !!provider && !!signer && !!account;

  useEffect(() => {
    // 从初始化向导填入地址后，直接“记录输入地址”（也就是写入 ammAddr/tokenAddr）
    if (!initialAmmAddr || !initialTokenAddr) return;
    if (!isValidAddress(initialAmmAddr) || !isValidAddress(initialTokenAddr)) return;
    setAmmAddrInput(initialAmmAddr);
    setTokenAddrInput(initialTokenAddr);
    setAmmAddr(initialAmmAddr);
    setTokenAddr(initialTokenAddr);
    setMessage("已从初始化向导填入 SimpleAMM 与 Token 地址，请点击“刷新状态”。");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAmmAddr, initialTokenAddr]);

  const ammContract = useMemo(() => {
    if (!provider || !valid) return null;
    return new ethers.Contract(ammAddr, SIMPLE_AMM_ABI, provider);
  }, [provider, ammAddr, valid]);

  const tokenContract = useMemo(() => {
    if (!provider || !valid) return null;
    return new ethers.Contract(tokenAddr, ERC20_ABI, provider);
  }, [provider, tokenAddr, valid]);

  const refresh = async () => {
    if (!provider) return;
    try {
      setError("");
      if (!valid || !ammAddr || !tokenAddr) throw new Error("请先填写/确认合约地址");
      setBusy(true);

      const amm = new ethers.Contract(ammAddr, SIMPLE_AMM_ABI, provider);
      const token = new ethers.Contract(tokenAddr, ERC20_ABI, provider);

      const [res, totalL, feeRate] = await Promise.all([
        amm.getReserves(),
        amm.totalLiquidity(),
        amm.getFeeRate(),
      ]);

      setReserveEth(res[0]);
      setReserveToken(res[1]);
      setTotalLiquidity(totalL);
      setFeeBps(feeRate);

      const [decimals, symbol, balance, ethBal] = await Promise.all([
        token.decimals(),
        token.symbol(),
        token.balanceOf(account),
        provider.getBalance(account),
      ]);
      setTokenDecimals(Number(decimals));
      setTokenSymbol(symbol);
      setTokenBalance(balance);
      setEthBalance(ethBal);

      if (account) {
        const uL: bigint = await amm.getUserLiquidity(account);
        setUserLiquidity(uL);
        // getUserShare/getUserAssets revert when totalLiquidity=0
        if (totalL > 0n && uL > 0n) {
          const [share, assets] = await Promise.all([
            amm.getUserShare(account),
            amm.getUserAssets(account),
          ]);
          setUserShareBps(share);
          setUserAssetsEth(assets[0]);
          setUserAssetsToken(assets[1]);
        } else {
          setUserShareBps(0n);
          setUserAssetsEth(0n);
          setUserAssetsToken(0n);
        }
      }

      const allow = await token.allowance(account, ammAddr);
      setAllowance(allow);
      setSwapOutPreview("");
      setSwapMinOutPreview("");
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const loadInputs = async () => {
    setError("");
    setMessage("");
    const a = isValidAddress(ammAddrInput);
    const t = isValidAddress(tokenAddrInput);
    if (!a) {
      setError("AMM 合约地址不合法");
      return;
    }
    if (!t) {
      setError("Token 合约地址不合法");
      return;
    }
    setAmmAddr(a);
    setTokenAddr(t);
    setMessage("已记录输入地址，点击“刷新”读取状态");
  };

  const tokenRequiredForAdd = useMemo(() => {
    if (!reserveEth || !reserveToken) return parseUnits(tokenDesired || "0", tokenDecimals);
    // tokenRequired = ethIn * reserveToken / reserveEth
    try {
      const ethWei = parseUnits(ethIn || "0", 18);
      const req = (ethWei * reserveToken) / reserveEth;
      return req;
    } catch {
      return 0n;
    }
  }, [ethIn, reserveEth, reserveToken, tokenDesired, tokenDecimals]);

  const addLiquidityPreview = useMemo(() => {
    if (!valid) return null;
    try {
      const ethWei = parseUnits(ethIn || "0", 18);
      const tokenWei = parseUnits(tokenDesired || "0", tokenDecimals);

      if (reserveEth === 0n && reserveToken === 0n) {
        const liquidity = isqrt(ethWei * tokenWei);
        return { liquidity };
      }

      const required = (ethWei * reserveToken) / reserveEth;
      if (tokenWei < required) return { error: "tokenDesired 不够：需要至少 tokenRequired" };
      const mintedFromEth = (ethWei * totalLiquidity) / reserveEth;
      const mintedFromToken = (required * totalLiquidity) / reserveToken;
      const liquidity = mintedFromEth < mintedFromToken ? mintedFromEth : mintedFromToken;
      return { liquidity, required };
    } catch (e: any) {
      return { error: e?.message ?? String(e) };
    }
  }, [valid, ethIn, tokenDesired, tokenDecimals, reserveEth, reserveToken, totalLiquidity]);

  const estimateSwapOut = async (direction: "ethToToken" | "tokenToEth") => {
    if (!ammContract) return;
    try {
      setError("");
      const deadline = deadlineFromNow(swapDeadlineMinutes);
      const isEthToToken = direction === "ethToToken";
      const amountInWei = isEthToToken
        ? parseUnits(swapEthIn || "0", 18)
        : parseUnits(swapTokenIn || "0", tokenDecimals);

      const expected = await ammContract.getAmountOut(amountInWei, isEthToToken);
      const minOut = minOutFromSlippage(expected, minOutSlippage);

      setSwapOutPreview(
        `${formatTokenAmount(expected, isEthToToken ? tokenDecimals : 18)}（预估）`,
      );
      setSwapMinOutPreview(
        `${formatTokenAmount(minOut, isEthToToken ? tokenDecimals : 18)}（minOut, slippage ${minOutSlippage}%）`,
      );
      // deadline 此处不用于显示，留给 tx 时传
      void deadline;
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };

  const approveIfNeeded = async (amountWei: bigint) => {
    if (!signer || !valid) return;
    const token = new ethers.Contract(tokenAddr, ERC20_ABI, signer);
    const allow = await token.allowance(account, ammAddr);
    if (allow >= amountWei) {
      setMessage("Allowance 已足够");
      return;
    }
    setMessage("正在发送 approve...");
    const tx = await token.approve(ammAddr, amountWei);
    await tx.wait();
    const newAllow = await token.allowance(account, ammAddr);
    setAllowance(newAllow);
    setMessage("approve 成功");
  };

  const onAddLiquidity = async () => {
    if (!provider || !signer) return;
    if (!valid) {
      setError("请先填写并确认合约地址");
      return;
    }
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const amm = new ethers.Contract(ammAddr, SIMPLE_AMM_ABI, signer);
      const ethWei = parseUnits(ethIn || "0", 18);
      const tokenWei = parseUnits(tokenDesired || "0", tokenDecimals);
      if (ethWei <= 0n) throw new Error("ETH 输入必须 > 0");
      if (tokenWei <= 0n) throw new Error("tokenDesired 必须 > 0");
      await approveIfNeeded(tokenWei);

      const deadline = deadlineFromNow(20);
      const tx = await amm.addLiquidity(tokenWei, deadline, { value: ethWei });
      await tx.wait();
      setMessage("addLiquidity 成功，正在刷新状态...");
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onRemoveLiquidity = async () => {
    if (!provider || !signer) return;
    if (!valid) {
      setError("请先填写并确认合约地址");
      return;
    }
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const amm = new ethers.Contract(ammAddr, SIMPLE_AMM_ABI, signer);
      const liq = parseUnits(liquidityIn || "0", 0); // liquidity 是 uint256，不带小数
      if (liq <= 0n) throw new Error("liquidityIn 必须 > 0");
      const deadline = deadlineFromNow(20);
      void deadline;
      const [ethOutExp, tokenOutExp] = await amm.removeLiquidity.staticCall(liq);

      const tx = await amm.removeLiquidity(liq);
      await tx.wait();
      setMessage(`removeLiquidity 成功：预估回收 ETH=${formatTokenAmount(ethOutExp, 18)}, Token=${formatTokenAmount(tokenOutExp, tokenDecimals)}`);
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSwapEthToToken = async () => {
    if (!provider || !signer) return;
    if (!valid) {
      setError("请先填写并确认合约地址");
      return;
    }
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const amm = new ethers.Contract(ammAddr, SIMPLE_AMM_ABI, signer);
      const amountIn = parseUnits(swapEthIn || "0", 18);
      if (amountIn <= 0n) throw new Error("swapEthIn 必须 > 0");

      const expected = await amm.getAmountOut(amountIn, true);
      const minOut = minOutFromSlippage(expected, minOutSlippage);
      const deadline = deadlineFromNow(swapDeadlineMinutes);

      const tx = await amm.swapExactETHForTokens(minOut, deadline, { value: amountIn });
      await tx.wait();
      setMessage(`swap 成功：期望获得 Token 约 ${formatTokenAmount(expected, tokenDecimals)}，minOut=${formatTokenAmount(minOut, tokenDecimals)}`);
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSwapTokenToEth = async () => {
    if (!provider || !signer) return;
    if (!valid) {
      setError("请先填写并确认合约地址");
      return;
    }
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const amm = new ethers.Contract(ammAddr, SIMPLE_AMM_ABI, signer);
      const amountIn = parseUnits(swapTokenIn || "0", tokenDecimals);
      if (amountIn <= 0n) throw new Error("swapTokenIn 必须 > 0");

      const expected = await amm.getAmountOut(amountIn, false);
      const minOut = minOutFromSlippage(expected, minOutSlippage);
      const deadline = deadlineFromNow(swapDeadlineMinutes);

      await approveIfNeeded(amountIn);
      const tx = await amm.swapExactTokensForETH(amountIn, minOut, deadline);
      await tx.wait();
      setMessage(`swap 成功：期望获得 ETH 约 ${formatTokenAmount(expected, 18)}，minOut=${formatTokenAmount(minOut, 18)}`);
      await refresh();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="card">
        <div className="cardHeader">
          <h3 className="cardTitle">SimpleAMM</h3>
        </div>
        <div className="cardBody">
          <div className="fieldGrid">
            <div className="field">
              <label>SimpleAMM 地址</label>
              <input value={ammAddrInput} onChange={(e) => setAmmAddrInput(e.target.value)} placeholder="0x..." />
            </div>
            <div className="field">
              <label>Token 地址（SimpleAMM 构造函数里的 token）</label>
              <input value={tokenAddrInput} onChange={(e) => setTokenAddrInput(e.target.value)} placeholder="0x..." />
            </div>
          </div>
          <div className="divider" />
          <div className="row">
            <button className="btn" onClick={loadInputs}>
              记录输入地址
            </button>
            <button className="btn primary" onClick={refresh} disabled={!provider}>
              刷新状态
            </button>
          </div>
          {!valid ? <div className="hint">填写合法的合约地址后即可开始交互。</div> : null}

          <div className="grid" style={{ marginTop: 16 }}>
            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">储备与价格</h3>
              </div>
              <div className="cardBody">
                <div className="kv">
                  <div className="k">reserveEth</div>
                  <div className="v">{formatTokenAmount(reserveEth, 18)}</div>
                </div>
                <div className="kv">
                  <div className="k">reserveToken</div>
                  <div className="v">{formatTokenAmount(reserveToken, tokenDecimals)}</div>
                </div>
                <div className="kv">
                  <div className="k">totalLiquidity</div>
                  <div className="v">{totalLiquidity.toString()}</div>
                </div>
                <div className="kv">
                  <div className="k">feeBps</div>
                  <div className="v">{feeBps.toString()} bps</div>
                </div>
                <div className="hint">
                  Spot 价格会随交换改变，这是 `x*y=k` 导致的滑点。
                </div>
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">你的资产</h3>
              </div>
              <div className="cardBody">
                <div className="kv">
                  <div className="k">ETH 余额</div>
                  <div className="v">{formatTokenAmount(ethBalance, 18)}</div>
                </div>
                <div className="kv">
                  <div className="k">{tokenSymbol} 余额</div>
                  <div className="v">{formatTokenAmount(tokenBalance, tokenDecimals)}</div>
                </div>
                <div className="kv">
                  <div className="k">allowance(给 AMM)</div>
                  <div className="v">{formatTokenAmount(allowance, tokenDecimals)}</div>
                </div>
                <div className="divider" />
                <div className="kv">
                  <div className="k">userLiquidity</div>
                  <div className="v">{userLiquidity.toString()}</div>
                </div>
                <div className="kv">
                  <div className="k">userShare</div>
                  <div className="v">{(Number(userShareBps) / 100).toFixed(2)}%</div>
                </div>
                <div className="kv">
                  <div className="k">可回收 ETH（按份额估算）</div>
                  <div className="v">{formatTokenAmount(userAssetsEth, 18)}</div>
                </div>
                <div className="kv">
                  <div className="k">可回收 Token（按份额估算）</div>
                  <div className="v">{formatTokenAmount(userAssetsToken, tokenDecimals)}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="divider" />

          <div className="grid">
            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">添加流动性</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>ethIn (ETH)</label>
                    <input value={ethIn} onChange={(e) => setEthIn(e.target.value)} />
                    <div className="hint">合约会把这部分加入 reserveEth。</div>
                  </div>
                  <div className="field sm">
                    <label>tokenAmountDesired ({tokenSymbol})</label>
                    <input value={tokenDesired} onChange={(e) => setTokenDesired(e.target.value)} />
                    <div className="hint">
                      若池子非空：合约内部 tokenRequired = ethIn * reserveToken / reserveEth。
                    </div>
                  </div>
                  <div className="field xs">
                    <label>估算</label>
                    <div className="hint">
                      {addLiquidityPreview && "error" in addLiquidityPreview
                        ? (addLiquidityPreview as any).error
                        : addLiquidityPreview
                          ? `mint 约 ${((addLiquidityPreview as any).liquidity as bigint).toString()}`
                          : "-"}
                    </div>
                  </div>
                </div>

                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn good" disabled={!provider || !signer || !connected} onClick={onAddLiquidity}>
                    addLiquidity
                  </button>
                </div>

                {reserveEth !== 0n || reserveToken !== 0n ? (
                  <div className="hint" style={{ marginTop: 10 }}>
                    当前 tokenRequired（非空情况下合约要求的最小值）约：{" "}
                    {formatTokenAmount(tokenRequiredForAdd, tokenDecimals)}
                  </div>
                ) : (
                  <div className="hint" style={{ marginTop: 10 }}>
                    当前池子储备为 0，因此首次添加时 liquidity = sqrt(ethIn * tokenDesired)。
                  </div>
                )}
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">移除流动性</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>liquidity（uint256，不带小数）</label>
                    <input value={liquidityIn} onChange={(e) => setLiquidityIn(e.target.value)} placeholder="0" />
                    <div className="hint">建议填你的 userLiquidity。</div>
                  </div>
                  <div className="field xs">
                    <label>你的最大值</label>
                    <div className="hint">{userLiquidity.toString()}</div>
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn danger" disabled={!provider || !signer || !account} onClick={onRemoveLiquidity}>
                    removeLiquidity
                  </button>
                </div>
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">Swap: ETH to Token</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>ethIn</label>
                    <input value={swapEthIn} onChange={(e) => setSwapEthIn(e.target.value)} />
                  </div>
                  <div className="field sm">
                    <label>minOut slippage (%)</label>
                    <input
                      value={minOutSlippage}
                      onChange={(e) => setMinOutSlippage(Number(e.target.value))}
                    />
                  </div>
                  <div className="field xs">
                    <label>deadline (min)</label>
                    <input
                      value={swapDeadlineMinutes}
                      onChange={(e) => setSwapDeadlineMinutes(Number(e.target.value))}
                    />
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn" onClick={() => estimateSwapOut("ethToToken")} disabled={!ammContract}>
                    预估输出
                  </button>
                  <button className="btn good" onClick={onSwapEthToToken} disabled={!provider || !signer}>
                    swapExactETHForTokens
                  </button>
                </div>
                {swapOutPreview ? <div className="hint" style={{ marginTop: 10 }}>{swapOutPreview}</div> : null}
                {swapMinOutPreview ? <div className="hint">{swapMinOutPreview}</div> : null}
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">Swap: Token to ETH</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>{tokenSymbol} in</label>
                    <input value={swapTokenIn} onChange={(e) => setSwapTokenIn(e.target.value)} />
                  </div>
                  <div className="field sm">
                    <label>minOut slippage (%)</label>
                    <input
                      value={minOutSlippage}
                      onChange={(e) => setMinOutSlippage(Number(e.target.value))}
                    />
                  </div>
                  <div className="field xs">
                    <label>deadline (min)</label>
                    <input
                      value={swapDeadlineMinutes}
                      onChange={(e) => setSwapDeadlineMinutes(Number(e.target.value))}
                    />
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn" onClick={() => estimateSwapOut("tokenToEth")} disabled={!ammContract}>
                    预估输出
                  </button>
                  <button className="btn good" onClick={onSwapTokenToEth} disabled={!provider || !signer}>
                    swapExactTokensForETH
                  </button>
                </div>
                {swapOutPreview ? <div className="hint" style={{ marginTop: 10 }}>{swapOutPreview}</div> : null}
                {swapMinOutPreview ? <div className="hint">{swapMinOutPreview}</div> : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function UniswapV2Panel({
  provider,
  signer,
  account,
  setBusy,
  setMessage,
  setError,
}: {
  provider: ethers.BrowserProvider | null;
  signer: ethers.Signer | null;
  account: string;
  setBusy: (v: boolean) => void;
  setMessage: (s: string) => void;
  setError: (s: string) => void;
}) {
  const [factoryAddrInput, setFactoryAddrInput] = useState("");
  const [tokenAInput, setTokenAInput] = useState("");
  const [tokenBInput, setTokenBInput] = useState("");

  const [factoryAddr, setFactoryAddr] = useState("");
  const [tokenA, setTokenA] = useState("");
  const [tokenB, setTokenB] = useState("");
  const [pairAddr, setPairAddr] = useState("");

  const [token0Addr, token1Addr] = useMemo(() => {
    if (!tokenA || !tokenB) return ["", ""];
    return tokenA.toLowerCase() < tokenB.toLowerCase() ? [tokenA, tokenB] : [tokenB, tokenA];
  }, [tokenA, tokenB]);

  const [token0Symbol, setToken0Symbol] = useState("TOKEN0");
  const [token1Symbol, setToken1Symbol] = useState("TOKEN1");
  const [dec0, setDec0] = useState(18);
  const [dec1, setDec1] = useState(18);

  const [reserve0, setReserve0] = useState<bigint>(0n);
  const [reserve1, setReserve1] = useState<bigint>(0n);
  const [totalLiquidity, setTotalLiquidity] = useState<bigint>(0n);
  const [feeBps, setFeeBps] = useState<bigint>(30n);

  const [userLiquidity, setUserLiquidity] = useState<bigint>(0n);
  const [userAssets0, setUserAssets0] = useState<bigint>(0n);
  const [userAssets1, setUserAssets1] = useState<bigint>(0n);

  const [syncDeadline, setSyncDeadline] = useState(20);

  // Add liquidity
  const [add0Desired, setAdd0Desired] = useState("10");
  const [add1Desired, setAdd1Desired] = useState("10");

  // Remove
  const [removeLiq, setRemoveLiq] = useState("0");

  // Swap
  const [swapMinSlippage, setSwapMinSlippage] = useState(0.5);
  const [swapDeadlineMinutes, setSwapDeadlineMinutes] = useState(20);
  const [swap0In, setSwap0In] = useState("1");
  const [swap1In, setSwap1In] = useState("1");

  // Generic swap
  const [genericDirection, setGenericDirection] = useState<"0to1" | "1to0">("0to1");
  const [genericAmountOut, setGenericAmountOut] = useState("0.5");
  const [genericInputBufferPct, setGenericInputBufferPct] = useState(1); // input 上浮百分比

  // TWAP consultFrom
  const [twapRecorded, setTwapRecorded] = useState(false);
  const [price0CumulativeStart, setPrice0CumulativeStart] = useState<bigint>(0n);
  const [price1CumulativeStart, setPrice1CumulativeStart] = useState<bigint>(0n);
  const [timestampStart, setTimestampStart] = useState<number>(0);
  const [twapAmountIn, setTwapAmountIn] = useState("1");
  const [twapTokenInIs0, setTwapTokenInIs0] = useState(true);
  const [twapAmountOutPreview, setTwapAmountOutPreview] = useState<string>("");

  const factoryValid = useMemo(() => !!isValidAddress(factoryAddr), [factoryAddr]);
  const tokensValid = useMemo(() => !!isValidAddress(tokenA) && !!isValidAddress(tokenB) && token0Addr && token1Addr, [tokenA, tokenB, token0Addr, token1Addr]);
  const pairValid = useMemo(() => !!isValidAddress(pairAddr), [pairAddr]);

  const factoryContract = useMemo(() => {
    if (!provider || !factoryValid) return null;
    return new ethers.Contract(factoryAddr, UNISWAP_V2_FACTORY_ABI, provider);
  }, [provider, factoryAddr, factoryValid]);

  const pairContract = useMemo(() => {
    if (!provider || !pairValid) return null;
    return new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, provider);
  }, [provider, pairAddr, pairValid]);

  const token0Contract = useMemo(() => {
    if (!provider || !token0Addr) return null;
    return new ethers.Contract(token0Addr, ERC20_ABI, provider);
  }, [provider, token0Addr]);

  const token1Contract = useMemo(() => {
    if (!provider || !token1Addr) return null;
    return new ethers.Contract(token1Addr, ERC20_ABI, provider);
  }, [provider, token1Addr]);

  const loadInputs = () => {
    const f = isValidAddress(factoryAddrInput);
    const a = isValidAddress(tokenAInput);
    const b = isValidAddress(tokenBInput);
    if (!f) return setError("factory 地址不合法");
    if (!a || !b) return setError("token 地址不合法");
    setFactoryAddr(f);
    setTokenA(a);
    setTokenB(b);
    setPairAddr("");
    setTwapRecorded(false);
    setTwapAmountOutPreview("");
    setMessage("已记录输入，请创建/加载 pair 后点击“刷新 Pair 状态”。");
  };

  const createPair = async () => {
    if (!provider || !signer) return;
    try {
      setError("");
      setMessage("");
      setBusy(true);
      if (!factoryValid || !tokensValid) throw new Error("请先填写合法的 factory/token 地址");
      const f = new ethers.Contract(factoryAddr, UNISWAP_V2_FACTORY_ABI, signer);
      const existing = await f.findPair(tokenA, tokenB);
      if (existing !== ethers.ZeroAddress) {
        setPairAddr(existing);
        setMessage("pair 已存在，已加载 pair 地址，点击刷新即可。");
        return;
      }
      setMessage("正在创建 pair...");
      const tx = await f.createPair(tokenA, tokenB);
      await tx.wait();
      const p = await f.findPair(tokenA, tokenB);
      if (p === ethers.ZeroAddress) throw new Error("创建成功但未找到 pair（异常）");
      setPairAddr(p);
      setMessage("createPair 成功，点击刷新读取储备。");
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const refreshPair = async () => {
    if (!provider) return;
    try {
      setError("");
      setMessage("");
      if (!pairValid) throw new Error("请先创建/填入 pair 地址（或让 createPair 自动填入）");
      setBusy(true);

      const pair = new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, provider);
      const [reserves, tL, feeRate] = await Promise.all([
        pair.getReserves(),
        pair.totalLiquidity(),
        pair.getFeeRate(),
      ]);
      setReserve0(reserves[0]);
      setReserve1(reserves[1]);
      setTotalLiquidity(tL);
      setFeeBps(feeRate);

      const t0 = new ethers.Contract(token0Addr, ERC20_ABI, provider);
      const t1 = new ethers.Contract(token1Addr, ERC20_ABI, provider);
      const [d0, d1, s0, s1] = await Promise.all([t0.decimals(), t1.decimals(), t0.symbol(), t1.symbol()]);
      setDec0(Number(d0));
      setDec1(Number(d1));
      setToken0Symbol(s0);
      setToken1Symbol(s1);

      if (account) {
        const [uL, assets] = await Promise.all([
          pair.getUserLiquidity(account),
          pair.getUserAssets(account),
        ]);
        setUserLiquidity(uL);
        setUserAssets0(assets[0]);
        setUserAssets1(assets[1]);
      }
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const approveTokenToPairIfNeeded = async (tokenAddr: string, amountWei: bigint) => {
    if (!signer || !pairAddr) return;
    const token = new ethers.Contract(tokenAddr, ERC20_ABI, signer);
    const allow = await token.allowance(account, pairAddr);
    if (allow >= amountWei) return;
    const tx = await token.approve(pairAddr, amountWei);
    await tx.wait();
  };

  const addPreview = useMemo(() => {
    if (!pairValid) return null;
    try {
      const a0 = parseUnits(add0Desired || "0", dec0);
      const a1 = parseUnits(add1Desired || "0", dec1);
      if (reserve0 === 0n && reserve1 === 0n) {
        return { liquidity: isqrt(a0 * a1) };
      }
      // token0Required=token1AmountDesired*Reserve0/Reserve1
      const token0Required = (a1 * reserve0) / reserve1;
      if (a0 < token0Required) return { error: "add0Desired 不够：需要 >= token0Required" };
      const mintedFromToken0 = (a0 * totalLiquidity) / reserve0;
      const mintedFromToken1 = (a1 * totalLiquidity) / reserve1;
      const liquidity = mintedFromToken0 < mintedFromToken1 ? mintedFromToken0 : mintedFromToken1;
      return { liquidity, token0Required };
    } catch (e: any) {
      return { error: e?.message ?? String(e) };
    }
  }, [pairValid, add0Desired, add1Desired, dec0, dec1, reserve0, reserve1, totalLiquidity]);

  const onAddLiquidity = async () => {
    if (!provider || !signer) return;
    if (!pairValid) {
      setError("pair 无效");
      return;
    }
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const pair = new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, signer);
      const a0 = parseUnits(add0Desired || "0", dec0);
      const a1 = parseUnits(add1Desired || "0", dec1);
      if (a0 <= 0n || a1 <= 0n) throw new Error("两个 desired 都必须 > 0");

      await approveTokenToPairIfNeeded(token0Addr, a0);
      await approveTokenToPairIfNeeded(token1Addr, a1);

      const deadline = deadlineFromNow(20);
      const tx = await pair.addLiquidity(a0, a1, deadline);
      await tx.wait();
      setMessage("addLiquidity 成功，刷新中...");
      await refreshPair();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onRemoveLiquidity = async () => {
    if (!provider || !signer) return;
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const pair = new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, signer);
      const liq = parseUnits(removeLiq || "0", 0);
      if (liq <= 0n) throw new Error("removeLiq 必须 > 0");
      const out = await pair.removeLiquidity.staticCall(liq, deadlineFromNow(20));
      const tx = await pair.removeLiquidity(liq, deadlineFromNow(20));
      await tx.wait();
      setMessage(`removeLiquidity 成功：token0Out=${formatTokenAmount(out[0], dec0)}, token1Out=${formatTokenAmount(out[1], dec1)}`);
      await refreshPair();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSwap0To1 = async () => {
    if (!provider || !signer || !pairValid) return;
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const pair = new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, signer);
      const amountIn = parseUnits(swap0In || "0", dec0);
      if (amountIn <= 0n) throw new Error("swap0In 必须 > 0");
      const expected = await pair.getAmountOut(amountIn, true);
      const minOut = minOutFromSlippage(expected, swapMinSlippage);
      await approveTokenToPairIfNeeded(token0Addr, amountIn);
      const deadline = deadlineFromNow(swapDeadlineMinutes);
      const tx = await pair.swapExactToken0ForToken1(amountIn, minOut, deadline);
      await tx.wait();
      setMessage(`swap token0->token1 成功：预估 out=${formatTokenAmount(expected, dec1)}, minOut=${formatTokenAmount(minOut, dec1)}`);
      await refreshPair();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSwap1To0 = async () => {
    if (!provider || !signer || !pairValid) return;
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const pair = new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, signer);
      const amountIn = parseUnits(swap1In || "0", dec1);
      if (amountIn <= 0n) throw new Error("swap1In 必须 > 0");
      const expected = await pair.getAmountOut(amountIn, false);
      const minOut = minOutFromSlippage(expected, swapMinSlippage);
      await approveTokenToPairIfNeeded(token1Addr, amountIn);
      const deadline = deadlineFromNow(swapDeadlineMinutes);
      const tx = await pair.swapExactToken1ForToken0(amountIn, minOut, deadline);
      await tx.wait();
      setMessage(`swap token1->token0 成功：预估 out=${formatTokenAmount(expected, dec0)}, minOut=${formatTokenAmount(minOut, dec0)}`);
      await refreshPair();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSync = async () => {
    if (!provider || !signer || !pairValid) return;
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const pair = new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, signer);
      const tx = await pair.sync();
      await tx.wait();
      setMessage("sync 成功（更新 reserve 与 TWAP 累计），刷新中...");
      await refreshPair();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSkim = async () => {
    if (!provider || !signer || !pairValid) return;
    try {
      setError("");
      setMessage("");
      setBusy(true);
      const pair = new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, signer);
      const tx = await pair.skim(account);
      await tx.wait();
      setMessage("skim 成功（把多余资产转给自己），刷新中...");
      await refreshPair();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onRecordTwapStart = async () => {
    if (!provider) return;
    try {
      setError("");
      if (!pairContract) throw new Error("pair 合约不可用");
      const res = await pairContract.currentCumulativePrices();
      setPrice0CumulativeStart(res[0]);
      setPrice1CumulativeStart(res[1]);
      setTimestampStart(Number(res[2]));
      setTwapRecorded(true);
      setTwapAmountOutPreview("");
      setMessage("已记录 TWAP 起点，等待一段时间后点击计算即可。");
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };

  const onConsultTwap = async () => {
    if (!provider) return;
    try {
      setError("");
      if (!pairContract) throw new Error("pair 合约不可用");
      if (!twapRecorded) throw new Error("请先“记录起点”");
      const amountInWei = twapTokenInIs0 ? parseUnits(twapAmountIn, dec0) : parseUnits(twapAmountIn, dec1);
      const out = await pairContract.consultFrom(
        twapTokenInIs0,
        amountInWei,
        price0CumulativeStart,
        price1CumulativeStart,
        timestampStart,
      );
      const outFmt = formatTokenAmount(out, twapTokenInIs0 ? dec1 : dec0);
      setTwapAmountOutPreview(outFmt);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };

  const onGenericSwap = async () => {
    if (!provider || !signer || !pairValid) return;
    try {
      setError("");
      setMessage("");
      setBusy(true);

      // 通过当前 reserve 反解出 amountInNeeded，然后先转入 pair，再调用 swap(amount0Out, amount1Out, to)
      const pair = new ethers.Contract(pairAddr, UNISWAP_V2_PAIR_ABI, signer);

      const outAmount = parseUnits(genericAmountOut || "0", genericDirection === "0to1" ? dec1 : dec0);
      if (outAmount <= 0n) throw new Error("genericAmountOut 必须 > 0");

      if (genericDirection === "0to1") {
        // token0 in -> token1 out
        const amountInNeeded = getAmountInFromAmountOut(outAmount, reserve0, reserve1, feeBps);
        const amountInToSend = (amountInNeeded * BigInt(100 + Math.floor(genericInputBufferPct))) / 100n;
        const token0 = new ethers.Contract(token0Addr, ERC20_ABI, signer);
        await token0.transfer(pairAddr, amountInToSend);
        await pair.swap(0n, outAmount, account);
      } else {
        // token1 in -> token0 out
        const amountInNeeded = getAmountInFromAmountOut(outAmount, reserve1, reserve0, feeBps);
        const amountInToSend = (amountInNeeded * BigInt(100 + Math.floor(genericInputBufferPct))) / 100n;
        const token1 = new ethers.Contract(token1Addr, ERC20_ABI, signer);
        await token1.transfer(pairAddr, amountInToSend);
        await pair.swap(outAmount, 0n, account);
      }

      setMessage("generic swap 提交成功，刷新中...");
      await refreshPair();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="card col12">
        <div className="cardHeader">
          <h3 className="cardTitle">UniswapV2Pair</h3>
        </div>
        <div className="cardBody">
          <div className="fieldGrid">
            <div className="field">
              <label>Factory 地址</label>
              <input value={factoryAddrInput} onChange={(e) => setFactoryAddrInput(e.target.value)} placeholder="0x..." />
            </div>
            <div className="field">
              <label>Token A 地址</label>
              <input value={tokenAInput} onChange={(e) => setTokenAInput(e.target.value)} placeholder="0x..." />
            </div>
            <div className="field">
              <label>Token B 地址</label>
              <input value={tokenBInput} onChange={(e) => setTokenBInput(e.target.value)} placeholder="0x..." />
            </div>
          </div>

          <div className="divider" />
          <div className="row">
            <button className="btn" onClick={loadInputs}>
              记录输入地址
            </button>
            <button className="btn primary" disabled={!provider || !signer} onClick={createPair}>
              createPair / 加载 pair
            </button>
            <button className="btn" disabled={!provider} onClick={refreshPair}>
              刷新 Pair 状态
            </button>
          </div>

          {pairAddr ? (
            <div className="hint" style={{ marginTop: 10 }}>
              当前 pair: <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace" }}>{pairAddr}</span>
            </div>
          ) : null}

          <div className="divider" />

          <div className="grid">
            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">储备与费率</h3>
              </div>
              <div className="cardBody">
                <div className="kv">
                  <div className="k">token0</div>
                  <div className="v">{token0Symbol} ({token0Addr.slice(0, 6)}...)</div>
                </div>
                <div className="kv">
                  <div className="k">token1</div>
                  <div className="v">{token1Symbol} ({token1Addr.slice(0, 6)}...)</div>
                </div>
                <div className="divider" />
                <div className="kv">
                  <div className="k">reserve0</div>
                  <div className="v">{formatTokenAmount(reserve0, dec0)}</div>
                </div>
                <div className="kv">
                  <div className="k">reserve1</div>
                  <div className="v">{formatTokenAmount(reserve1, dec1)}</div>
                </div>
                <div className="kv">
                  <div className="k">totalLiquidity</div>
                  <div className="v">{totalLiquidity.toString()}</div>
                </div>
                <div className="kv">
                  <div className="k">feeBps</div>
                  <div className="v">{feeBps.toString()} bps</div>
                </div>
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">你的份额</h3>
              </div>
              <div className="cardBody">
                <div className="kv">
                  <div className="k">userLiquidity</div>
                  <div className="v">{userLiquidity.toString()}</div>
                </div>
                <div className="kv">
                  <div className="k">可回收 token0</div>
                  <div className="v">{formatTokenAmount(userAssets0, dec0)}</div>
                </div>
                <div className="kv">
                  <div className="k">可回收 token1</div>
                  <div className="v">{formatTokenAmount(userAssets1, dec1)}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="divider" />

          <div className="grid">
            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">添加流动性</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>{token0Symbol} desired (token0AmountDesired)</label>
                    <input value={add0Desired} onChange={(e) => setAdd0Desired(e.target.value)} />
                  </div>
                  <div className="field sm">
                    <label>{token1Symbol} desired (token1AmountDesired)</label>
                    <input value={add1Desired} onChange={(e) => setAdd1Desired(e.target.value)} />
                  </div>
                  <div className="field xs">
                    <label>估算</label>
                    <div className="hint">
                      {addPreview && "error" in addPreview
                        ? (addPreview as any).error
                        : addPreview
                          ? `mint 约 ${(addPreview as any).liquidity?.toString?.() ?? "-"}`
                          : "-"}
                      {addPreview && "token0Required" in addPreview && (addPreview as any).token0Required
                        ? `，token0Required=${formatTokenAmount((addPreview as any).token0Required, dec0)}`
                        : ""}
                    </div>
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn good" disabled={!provider || !signer} onClick={onAddLiquidity}>
                    addLiquidity
                  </button>
                </div>
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">移除流动性</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>liquidity（uint256）</label>
                    <input value={removeLiq} onChange={(e) => setRemoveLiq(e.target.value)} />
                  </div>
                  <div className="field xs">
                    <label>你的最大值</label>
                    <div className="hint">{userLiquidity.toString()}</div>
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn danger" disabled={!provider || !signer} onClick={onRemoveLiquidity}>
                    removeLiquidity
                  </button>
                </div>
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">Swap: token0 to token1</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>{token0Symbol} in</label>
                    <input value={swap0In} onChange={(e) => setSwap0In(e.target.value)} />
                  </div>
                  <div className="field sm">
                    <label>slippage (%)</label>
                    <input value={swapMinSlippage} onChange={(e) => setSwapMinSlippage(Number(e.target.value))} />
                  </div>
                </div>
                <div className="fieldGrid" style={{ marginTop: 10 }}>
                  <div className="field xs">
                    <label>deadline (min)</label>
                    <input value={swapDeadlineMinutes} onChange={(e) => setSwapDeadlineMinutes(Number(e.target.value))} />
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn good" disabled={!provider || !signer} onClick={onSwap0To1}>
                    swapExactToken0ForToken1
                  </button>
                </div>
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">Swap: token1 to token0</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>{token1Symbol} in</label>
                    <input value={swap1In} onChange={(e) => setSwap1In(e.target.value)} />
                  </div>
                  <div className="field sm">
                    <label>slippage (%)</label>
                    <input value={swapMinSlippage} onChange={(e) => setSwapMinSlippage(Number(e.target.value))} />
                  </div>
                </div>
                <div className="fieldGrid" style={{ marginTop: 10 }}>
                  <div className="field xs">
                    <label>deadline (min)</label>
                    <input value={swapDeadlineMinutes} onChange={(e) => setSwapDeadlineMinutes(Number(e.target.value))} />
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn good" disabled={!provider || !signer} onClick={onSwap1To0}>
                    swapExactToken1ForToken0
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="divider" />

          <div className="grid">
            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">高级：sync / skim</h3>
              </div>
              <div className="cardBody">
                <div className="hint">
                  如果你在 pair 合约地址之外转过 token，`reserve0/reserve1` 可能不同步。可以用 `sync` 更新 reserve，并更新 TWAP 累计。
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn" disabled={!provider || !signer} onClick={onSync}>
                    sync()
                  </button>
                  <button className="btn" disabled={!provider || !signer} onClick={onSkim}>
                    skim(你的地址)
                  </button>
                </div>
              </div>
            </div>

            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">高级：通用 swap(amountOut)</h3>
              </div>
              <div className="cardBody">
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>方向</label>
                    <select value={genericDirection} onChange={(e) => setGenericDirection(e.target.value as any)}>
                      <option value="0to1">token0 in, token1 out</option>
                      <option value="1to0">token1 in, token0 out</option>
                    </select>
                  </div>
                  <div className="field sm">
                    <label>你想要的 amountOut</label>
                    <input value={genericAmountOut} onChange={(e) => setGenericAmountOut(e.target.value)} />
                    <div className="hint">这个 swap 没有 minOut；我们会按当前 reserve 反解出需要转入的 amountIn。</div>
                  </div>
                  <div className="field xs">
                    <label>amountIn buffer (%)</label>
                    <input value={genericInputBufferPct} onChange={(e) => setGenericInputBufferPct(Number(e.target.value))} />
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary" disabled={!provider || !signer || !pairValid} onClick={onGenericSwap}>
                    swap(通用)
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="divider" />

          <div className="grid">
            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">高级：TWAP consultFrom</h3>
              </div>
              <div className="cardBody">
                <div className="hint">
                  流程：先读取 `currentCumulativePrices()` 作为起点；等待一段时间后用 `consultFrom` 得到 TWAP 报价。
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn" disabled={!provider || !pairContract} onClick={onRecordTwapStart}>
                    记录起点 currentCumulativePrices
                  </button>
                </div>
                <div className="divider" />
                <div className="fieldGrid">
                  <div className="field sm">
                    <label>tokenIn 是否为 token0</label>
                    <select value={twapTokenInIs0 ? "yes" : "no"} onChange={(e) => setTwapTokenInIs0(e.target.value === "yes")}>
                      <option value="yes">token0 to token1</option>
                      <option value="no">token1 to token0</option>
                    </select>
                  </div>
                  <div className="field sm">
                    <label>amountIn</label>
                    <input value={twapAmountIn} onChange={(e) => setTwapAmountIn(e.target.value)} />
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn good" disabled={!provider || !pairContract} onClick={onConsultTwap}>
                    consultFrom 估算 amountOut
                  </button>
                </div>
                {twapAmountOutPreview ? (
                  <div className="hint" style={{ marginTop: 10 }}>
                    TWAP 预估 amountOut: {twapAmountOutPreview}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="card col6">
              <div className="cardHeader">
                <h3 className="cardTitle">pair 常见注意点</h3>
              </div>
              <div className="cardBody">
                <div className="hint">
                  1. token0/token1 由地址大小决定，前端会自动按地址排序显示。
                  <br />
                  2. 通用 `swap(amount0Out, amount1Out, to)` 需要你先把输入 token 转到 pair 合约地址，然后再调用 swap。
                  <br />
                  3. 如果你在链上转过 token 到 pair，建议先点 `sync()` 再 swap。
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

