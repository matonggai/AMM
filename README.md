# AMM 学习项目

这是一个基于 `Hardhat + Solidity + React + Ethers` 搭建的 Web3 自动做市商（AMM）学习项目。

项目包含合约开发、前端交互以及 Sepolia 测试网络部署流程，适合用于学习以下内容：
- ERC20 测试代币部署与 mint
- 恒定乘积做市商（`x * y = k`）原理
- `SimpleAMM` 的添加/移除流动性与 swap
- `Uniswap V2` 风格的 `Factory + Pair` 结构
- 使用 React 前端直接调用 Solidity 合约
- 在 Sepolia 上完成完整测试流程

---

## 项目包含的内容

本仓库主要包括以下模块：

- `TestToken`：可 mint 的 ERC20 测试代币
- `SimpleAMM`：一个 ETH 与单个 ERC20 组成的简化版 AMM
- `UniswapV2Factory`：负责创建交易对合约，使用 `CREATE2`
- `UniswapV2Pair`：简化版 Uniswap V2 风格 Pair 合约
- `frontend/`：基于 React 的前端交互页面
- `Sepolia 初始化向导`：可在前端直接部署 Token / AMM / Factory / Pair，并准备测试流动性

---

## 功能说明

### 1. SimpleAMM

支持以下操作：
- 添加流动性
- 移除流动性
- ETH 换 Token
- Token 换 ETH
- 查看储备量
- 查看手续费
- 查看用户流动性份额
- 查看按份额估算的可赎回资产

### 2. UniswapV2 风格交易对

支持以下操作：
- 部署两个 ERC20 测试代币
- 部署 `UniswapV2Factory`
- 创建交易对 Pair
- 添加 / 移除流动性
- `token0 -> token1` 与 `token1 -> token0` swap
- `sync / skim`
- 前端中的 TWAP 相关交互

---

## 项目结构

```text
contracts/
  SimpleAMM.sol
  TestToken.sol
  UniswapV2Factory.sol
  UniswapV2Pair.sol
scripts/
  deploy.ts
frontend/
  src/
    App.tsx
    SepoliaSetupWizard.tsx
```

---

## 环境变量配置

请在项目根目录创建 `.env` 文件，内容可参考 `.env.example`。

示例：

```env
PRIVATE_KEY=your_private_key_here
SEPOLIA_RPC_URL=https://your-sepolia-rpc-url
ETHERSCAN_API_KEY=your_etherscan_api_key
```

### 说明
- `PRIVATE_KEY`：用于部署合约的钱包私钥
- `SEPOLIA_RPC_URL`：Sepolia 网络的 RPC 地址
- `ETHERSCAN_API_KEY`：可选，用于合约验证

> 注意：不要把真实 `.env` 文件上传到 GitHub。

---

## 安装依赖

### 1. 安装合约端依赖

```bash
npm install
```

### 2. 安装前端依赖

```bash
cd frontend
npm install
```

---

## 编译合约

```bash
npm run compile
```

---

## 启动前端

```bash
cd frontend
npm run dev
```

默认访问地址：

```text
http://localhost:5173
```

---

## 部署到 Sepolia

使用根目录脚本部署：

```bash
npm run deploy:sepolia
```

---

## 本地开发

### 启动本地 Hardhat 节点

```bash
npm run node
```

### 重新编译合约

```bash
npm run compile
```

---

## 推荐测试流程

### 一、SimpleAMM 流程

1. 打开前端页面
2. 连接钱包并切换到 Sepolia 网络
3. 进入 `Sepolia 初始化向导`
4. 部署 `TestToken`
5. 给自己的钱包 mint 测试代币
6. 部署 `SimpleAMM`
7. 添加初始流动性
8. 回到 `SimpleAMM` 页面继续测试：
   - 刷新状态
   - 查看 reserve / fee / userLiquidity
   - 测试 swap
   - 测试 removeLiquidity

### 二、UniswapV2Pair 流程

1. 进入 `Sepolia 初始化向导`
2. 切换到 `UniswapV2Pair 流程`
3. 部署 `Token0`
4. 给自己 mint `Token0`
5. 部署 `Token1`
6. 给自己 mint `Token1`
7. 部署 `UniswapV2Factory`
8. 调用 `createPair`
9. 给 Pair 添加初始流动性
10. 回到 `UniswapV2Pair` 页面继续测试：
   - 刷新 pair 状态
   - 查看 `reserve0 / reserve1 / totalLiquidity`
   - 测试 swap
   - 测试 removeLiquidity
   - 测试 `sync / skim`

---

## 相关脚本

根目录 `package.json` 中常用脚本如下：

```bash
npm run compile        # 编译合约
npm run test           # 运行测试
npm run clean          # 清理缓存与构建产物
npm run node           # 启动本地 Hardhat 节点
npm run deploy:local   # 在本地网络执行部署脚本
npm run deploy:sepolia # 在 Sepolia 执行部署脚本
npm run verify         # 合约验证（需自行补完整参数）
```

---

## 注意事项

- 不要上传真实 `.env`
- 不要上传私钥
- 不要把这个项目当成生产环境 AMM 使用
- 本项目以学习和实验为主，合约实现是教学导向，不是生产级安全实现

---

## 适合学习的方向

如果你想继续扩展这个项目，可以考虑：
- 给 `SimpleAMM` 补更多测试
- 优化 `UniswapV2Pair` 的前端交互体验
- 增加合约事件展示
- 增加部署后地址持久化
- 增加价格曲线和滑点可视化
- 加入脚本自动化部署多个 Token / Pair

---

## 许可

本项目当前使用 `ISC` 许可协议。
