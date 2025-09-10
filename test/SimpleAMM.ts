import { expect } from "chai";
import { ethers } from "hardhat";

describe("SimpleAMM", function () {
  async function deployFixture() {
    const [deployer, user] = await ethers.getSigners();

    const Token = await ethers.getContractFactory("TestToken");
    const token = await Token.deploy("Token", "TKN");
    await token.waitForDeployment();

    const AMM = await ethers.getContractFactory("SimpleAMM");
    const amm = await AMM.deploy(await token.getAddress());
    await amm.waitForDeployment();

    // Mint and approve
    const tokensForLP = ethers.parseUnits("1000000", 18);
    await (await token.mint(deployer.address, tokensForLP)).wait();
    await (await token.approve(await amm.getAddress(), tokensForLP)).wait();

    // Initial liquidity: 5 ETH + 200 TKN
    const ethInit = ethers.parseEther("5");
    const tokenInit = ethers.parseUnits("200", 18);
    const latest = await ethers.provider.getBlock("latest");
    const now = BigInt(latest!.timestamp);
    const deadline = now + 3600n;
    await (
      await amm.addLiquidity(tokenInit, deadline, { value: ethInit })
    ).wait();

    return { deployer, user, token, amm, ethInit, tokenInit };
  }

  it("swaps ETH for Token with correct amountOut and updates reserves", async function () {
    const { user, token, amm } = await deployFixture();

    // Move tokens to user for later tests (not strictly needed for ETH->Token)
    // none

    // Prepare swap: 3 ETH
    const ethIn = ethers.parseEther("3");
    const latest = await ethers.provider.getBlock("latest");
    const now = BigInt(latest!.timestamp);
    const deadline = now + 3600n;

    // Expected out from view function
    const expectedOut = await amm.getAmountOut(ethIn, true);

    const userTokenBefore = await token.balanceOf(user.address);
    const [reserveEthBefore, reserveTokenBefore] = await amm.getReserves();

    const tx = await amm.connect(user).swapExactETHForTokens(0n, deadline, { value: ethIn });
    await tx.wait();

    const userTokenAfter = await token.balanceOf(user.address);
    const [reserveEthAfter, reserveTokenAfter] = await amm.getReserves();

    // Balances: user token increased by expectedOut
    expect(userTokenAfter - userTokenBefore).to.equal(expectedOut);

    // Reserves updated: ETH increased by ethIn, Token decreased by expectedOut
    expect(reserveEthAfter - reserveEthBefore).to.equal(ethIn);
    expect(reserveTokenBefore - reserveTokenAfter).to.equal(expectedOut);
  });

  it("addLiquidity 二次按比例注入（铸造份额与储备更新）", async function () {
    const { user, token, amm } = await deployFixture();

    // 读取初始储备和总 LP
    const [ethReserveBefore, tokenReserveBefore] = await amm.getReserves();
    const totalLiquidityBefore = await amm.totalLiquidity();

    // 用户准备按比例注入：1 ETH
    const ethIn = ethers.parseEther("1");
    const tokenRequired = (ethIn * tokenReserveBefore) / ethReserveBefore;

    // 给 user 铸造并授权足量 Token
    await (await token.mint(user.address, tokenRequired)).wait();
    await (await token.connect(user).approve(await amm.getAddress(), tokenRequired)).wait();

    // 计算预期铸造份额（基于注入前的状态）
    const mintedFromEth = (ethIn * totalLiquidityBefore) / ethReserveBefore;
    const mintedFromToken = (tokenRequired * totalLiquidityBefore) / tokenReserveBefore;
    const expectedMinted = mintedFromEth < mintedFromToken ? mintedFromEth : mintedFromToken;

    // 记录 user 的 LP 份额前值
    const userLiquidityBefore = await amm.liquidityOf(user.address);

    // 执行二次注入
    const latest2 = await ethers.provider.getBlock("latest");
    const now2 = BigInt(latest2!.timestamp);
    const deadline2 = now2 + 3600n;
    await (await amm.connect(user).addLiquidity(tokenRequired, deadline2, { value: ethIn })).wait();

    // 校验储备和 LP 份额
    const [ethReserveAfter, tokenReserveAfter] = await amm.getReserves();
    expect(ethReserveAfter - ethReserveBefore).to.equal(ethIn);
    expect(tokenReserveAfter - tokenReserveBefore).to.equal(tokenRequired);

    const totalLiquidityAfter = await amm.totalLiquidity();
    expect(totalLiquidityAfter - totalLiquidityBefore).to.equal(expectedMinted);

    const userLiquidityAfter = await amm.liquidityOf(user.address);
    expect(userLiquidityAfter - userLiquidityBefore).to.equal(expectedMinted);
  });
  it("swaps Token for ETH with correct amountOut and updates reserves", async function () {
    const { user, token, amm } = await deployFixture();

    // Move tokens to user for later tests (not strictly needed for ETH->Token)
    // none

    // Prepare swap: 3 ETH
    const tokenIn=ethers.parseUnits("100",18)
    const latest = await ethers.provider.getBlock("latest");
    const now = BigInt(latest!.timestamp);
    const deadline = now + 3600n;

    // Expected out from view function
    const expectedOut = await amm.getAmountOut(tokenIn, false);

    // 给 user 铸造并授权足量 Token
    await (await token.mint(user.address, tokenIn)).wait();
    await (await token.connect(user).approve(await amm.getAddress(), tokenIn)).wait();

    const userTokenBefore = await token.balanceOf(user.address);
    const [reserveEthBefore, reserveTokenBefore] = await amm.getReserves();

    const tx = await amm.connect(user).swapExactTokensForETH(tokenIn,0,deadline);
    await tx.wait();

    const userTokenAfter = await token.balanceOf(user.address);
    const [reserveEthAfter, reserveTokenAfter] = await amm.getReserves();

    // Balances: user token increased by expectedOut
    expect(userTokenBefore - userTokenAfter).to.equal(tokenIn);

    // Reserves updated: ETH increased by ethIn, Token decreased by expectedOut
    expect(reserveEthAfter - reserveEthBefore).to.equal(-expectedOut);
    expect(reserveTokenBefore - reserveTokenAfter).to.equal(-tokenIn);
  });
  it("removeLiquidity 赎回占比（资产返回与储备更新）", async function () {
    const { user, token, amm } = await deployFixture();
  
    // 初始储备与总份额
    const [ethReserveBefore, tokenReserveBefore] = await amm.getReserves();
    const totalLiquidityBefore = await amm.totalLiquidity();
  
    // 用户按比例二次注入：1 ETH
    const ethIn = ethers.parseEther("1");
    const tokenRequired = (ethIn * tokenReserveBefore) / ethReserveBefore;
  
    await (await token.mint(user.address, tokenRequired)).wait();
    await (await token.connect(user).approve(await amm.getAddress(), tokenRequired)).wait();
  
    const latest = await ethers.provider.getBlock("latest");
    const deadline = BigInt(latest!.timestamp) + 3600n;
    await (await amm.connect(user).addLiquidity(tokenRequired, deadline, { value: ethIn })).wait();
  
    // 注入后的储备与总份额
    const ethReserve2 = ethReserveBefore + ethIn;
    const tokenReserve2 = tokenReserveBefore + tokenRequired;
    const totalLiquidity2 = (await amm.totalLiquidity());
  
    // 刚才铸造的份额（用于赎回）
    const mintedFromEth = (ethIn * totalLiquidityBefore) / ethReserveBefore;
    const mintedFromToken = (tokenRequired * totalLiquidityBefore) / tokenReserveBefore;
    const minted = mintedFromEth < mintedFromToken ? mintedFromEth : mintedFromToken;
  
    // 期望赎回（按比例）
    const expEthOut = (minted * ethReserve2) / totalLiquidity2;
    const expTokenOut = (minted * tokenReserve2) / totalLiquidity2;
  
    // 事件断言 + 执行赎回（由 user 调用）
    await expect(amm.connect(user).removeLiquidity(minted))
      .to.emit(amm, "LiquidityRemoved")
      .withArgs(user.address, expEthOut, expTokenOut, minted);
  
    // 储备应减少相应数量
    const [ethReserveAfter, tokenReserveAfter] = await amm.getReserves();
    expect(ethReserve2 - ethReserveAfter).to.equal(expEthOut);
    expect(tokenReserve2 - tokenReserveAfter).to.equal(expTokenOut);
  
    // 总份额与用户份额应扣减
    const totalLiquidityAfter = await amm.totalLiquidity();
    const userLiquidityAfter = await amm.liquidityOf(user.address);
    expect(totalLiquidity2 - totalLiquidityAfter).to.equal(minted);
    expect(userLiquidityAfter).to.equal(0n);
  });
});


