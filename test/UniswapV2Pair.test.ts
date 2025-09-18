import { expect } from "chai";
import { ethers } from "hardhat";

describe("UniswapV2Pair", function () {
    let factory: any;
    let pair: any;
    let doge: any, pepe: any;
    let deployer: any, user: any;
    
    beforeEach(async function () {
        [deployer, user] = await ethers.getSigners();
        
        // 部署工厂合约
        const Factory = await ethers.getContractFactory("UniswapV2Factory");
        factory = await Factory.deploy();
        await factory.waitForDeployment();
        
        // 部署代币合约
        const Doge = await ethers.getContractFactory("Doge");
        const Pepe = await ethers.getContractFactory("Pepe");
        doge = await Doge.deploy("Doge", "DOGE");
        pepe = await Pepe.deploy("Pepe", "PEPE");
        await doge.waitForDeployment();
        await pepe.waitForDeployment();
        
        // 创建交易对
        await factory.createPair(await doge.getAddress(), await pepe.getAddress());
        const pairAddress = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
        pair = await ethers.getContractAt("UniswapV2Pair", pairAddress);
        
        // 给用户铸造代币
        const tokensForUser = ethers.parseUnits("1000000", 18);
        await doge.mint(user.address, tokensForUser);
        await pepe.mint(user.address, tokensForUser);
        await doge.mint(deployer.address, tokensForUser);
        await pepe.mint(deployer.address, tokensForUser);
        
        // 给用户授权代币（预授权大额）
        await doge.connect(user).approve(await pair.getAddress(), tokensForUser);
        await pepe.connect(user).approve(await pair.getAddress(), tokensForUser);
        await doge.approve(await pair.getAddress(), tokensForUser);
        await pepe.approve(await pair.getAddress(), tokensForUser);
    });
    
    describe("流动性管理", function () {
        it("初始添加流动性", async function () {
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            // 授权代币（使用预授权的大额）
            // 不需要重新授权，因为beforeEach中已经授权了大额
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            const tx = await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
            await tx.wait();
            
            // 验证储备量
            const [reserve0, reserve1] = await pair.getReserves();
            expect(reserve0).to.equal(dogeAmount);
            expect(reserve1).to.equal(pepeAmount);
            
            // 验证流动性
            const totalLiquidity = await pair.totalLiquidity();
            expect(totalLiquidity).to.be.gt(0);
            
            const deployerLiquidity = await pair.liquidityOf(deployer.address);
            expect(deployerLiquidity).to.equal(totalLiquidity);
        });
        
        it("二次添加流动性", async function () {
            // 先添加初始流动性
            const initialDoge = ethers.parseUnits("1000", 18);
            const initialPepe = ethers.parseUnits("2000", 18);
            
            // 使用预授权的大额，不需要重新授权
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            await pair.addLiquidity(initialDoge, initialPepe, deadline);
            
            // 用户添加流动性
            const userDoge = ethers.parseUnits("500", 18);
            const userPepe = ethers.parseUnits("1000", 18);
            
            // 使用预授权的大额，不需要重新授权
            
            const tx = await pair.connect(user).addLiquidity(userDoge, userPepe, deadline);
            await tx.wait();
            
            // 验证储备量更新
            const [reserve0, reserve1] = await pair.getReserves();
            expect(reserve0).to.equal(initialDoge + userDoge);
            expect(reserve1).to.equal(initialPepe + userPepe);
            
            // 验证用户流动性
            const userLiquidity = await pair.liquidityOf(user.address);
            expect(userLiquidity).to.be.gt(0);
        });
        
        it("移除流动性", async function () {
            // 添加流动性
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            // 使用预授权的大额，不需要重新授权
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
            
            const totalLiquidity = await pair.totalLiquidity();
            const liquidityToRemove = totalLiquidity / 2n; // 移除一半
            
            const deployerDogeBefore = await doge.balanceOf(deployer.address);
            const deployerPepeBefore = await pepe.balanceOf(deployer.address);
            
            const tx = await pair.removeLiquidity(liquidityToRemove, deadline);
            await tx.wait();
            
            const deployerDogeAfter = await doge.balanceOf(deployer.address);
            const deployerPepeAfter = await pepe.balanceOf(deployer.address);
            
            // 验证代币返回
            expect(deployerDogeAfter - deployerDogeBefore).to.be.gt(0);
            expect(deployerPepeAfter - deployerPepeBefore).to.be.gt(0);
            
            // 验证流动性减少
            const newTotalLiquidity = await pair.totalLiquidity();
            expect(newTotalLiquidity).to.equal(totalLiquidity - liquidityToRemove);
        });
    });
    
    describe("交易功能", function () {
        beforeEach(async function () {
            // 为每个测试添加初始流动性
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            // 使用预授权的大额，不需要重新授权
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
        });
        
        it("Doge -> Pepe 交换", async function () {
            const dogeIn = ethers.parseUnits("100", 18);
            // 使用预授权的大额，不需要重新授权
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            // 检查代币顺序
            const token0Address = await pair.token0();
            
            let expectedOut: bigint;
            let userBefore: bigint, userAfter: bigint;
            
            if (token0Address.toLowerCase() === (await doge.getAddress()).toLowerCase()) {
                // Doge是token0，Pepe是token1
                expectedOut = await pair.getAmountOut(dogeIn, true);
                userBefore = await doge.balanceOf(user.address);
                await pair.connect(user).swapExactToken0ForToken1(dogeIn, 0, deadline);
                userAfter = await pepe.balanceOf(user.address);
            } else {
                // Pepe是token0，Doge是token1
                expectedOut = await pair.getAmountOut(dogeIn, false);
                userBefore = await doge.balanceOf(user.address);
                await pair.connect(user).swapExactToken1ForToken0(dogeIn, 0, deadline);
                userAfter = await pepe.balanceOf(user.address);
            }
            expect(userAfter - userBefore).to.equal(expectedOut);
        });
        
        it("Pepe -> Doge 交换", async function () {
            const pepeIn = ethers.parseUnits("200", 18);
            // 使用预授权的大额，不需要重新授权
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            // 检查代币顺序
            const token0Address = await pair.token0();

            
            let expectedOut: bigint;
            let userBefore: bigint, userAfter: bigint;
            
            if (token0Address.toLowerCase() === (await doge.getAddress()).toLowerCase()) {
                // Doge是token0，Pepe是token1
                expectedOut = await pair.getAmountOut(pepeIn, false);
                userBefore = await doge.balanceOf(user.address);
                await pair.connect(user).swapExactToken1ForToken0(pepeIn, 0, deadline);
                userAfter = await doge.balanceOf(user.address);
            } else {
                // Pepe是token0，Doge是token1
                expectedOut = await pair.getAmountOut(pepeIn, true);
                userBefore = await doge.balanceOf(user.address);
                await pair.connect(user).swapExactToken0ForToken1(pepeIn, 0, deadline);
                userAfter = await doge.balanceOf(user.address);
            }
            
            // 验证Doge余额增加
            expect(userAfter - userBefore).to.equal(expectedOut);
        });
        
        it("滑点保护", async function () {
            const dogeIn = ethers.parseUnits("100", 18);
            // 使用预授权的大额，不需要重新授权
            
            const expectedOut = await pair.getAmountOut(dogeIn, true);
            const tooHighMinOut = expectedOut + ethers.parseUnits("1000", 18);
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            await expect(
                pair.connect(user).swapExactToken0ForToken1(dogeIn, tooHighMinOut, deadline)
            ).to.be.revertedWith("SLIPPAGE");
        });
    });
    
    describe("查询功能", function () {
        beforeEach(async function () {
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            // 使用预授权的大额，不需要重新授权
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
        });
        
        it("价格查询", async function () {
            const pricePepePerDoge = await pair.getPriceToken1PerToken0();
            const priceDogePerPepe = await pair.getPriceToken0PerToken1();
            
            expect(pricePepePerDoge).to.be.gt(0);
            expect(priceDogePerPepe).to.be.gt(0);
            
            // 价格应该互为倒数（考虑精度）
            const product = (pricePepePerDoge * priceDogePerPepe) / ethers.parseEther("1");
            expect(product).to.be.closeTo(ethers.parseEther("1"), ethers.parseEther("0.01"));
        });
        
        it("用户资产查询", async function () {
            const userLiquidity = await pair.getUserLiquidity(deployer.address);
            const userShare = await pair.getUserShare(deployer.address);
            const [userDoge, userPepe] = await pair.getUserAssets(deployer.address);
            
            expect(userLiquidity).to.be.gt(0);
            expect(userShare).to.be.gt(0);
            expect(userDoge).to.be.gt(0);
            expect(userPepe).to.be.gt(0);
        });
        
        it("手续费查询", async function () {
            const feeRate = await pair.getFeeRate();
            expect(feeRate).to.equal(30); // 0.3%
            
            const amount = ethers.parseUnits("1000", 18);
            const fee = await pair.calculateFee(amount);
            const expectedFee = (amount * 30n) / 10000n;
            expect(fee).to.equal(expectedFee);
        });
    });
});
