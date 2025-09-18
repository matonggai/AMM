import { expect } from "chai";
import { ethers } from "hardhat";

describe("UniswapV2 集成测试", function () {
    let factory: any;
    let doge: any, pepe: any, testToken: any;
    let deployer: any, user1: any, user2: any;
    
    beforeEach(async function () {
        [deployer, user1, user2] = await ethers.getSigners();
        
        // 部署工厂合约
        const Factory = await ethers.getContractFactory("UniswapV2Factory");
        factory = await Factory.deploy();
        await factory.waitForDeployment();
        
        // 部署代币合约
        const Doge = await ethers.getContractFactory("Doge");
        const Pepe = await ethers.getContractFactory("Pepe");
        const TestToken = await ethers.getContractFactory("TestToken");
        
        doge = await Doge.deploy("Doge", "DOGE");
        pepe = await Pepe.deploy("Pepe", "PEPE");
        testToken = await TestToken.deploy("TestToken", "TEST");
        
        await doge.waitForDeployment();
        await pepe.waitForDeployment();
        await testToken.waitForDeployment();
        
        // 给所有用户铸造代币
        const tokensForUser = ethers.parseUnits("1000000", 18);
        await doge.mint(deployer.address, tokensForUser);
        await pepe.mint(deployer.address, tokensForUser);
        await testToken.mint(deployer.address, tokensForUser);
        
        await doge.mint(user1.address, tokensForUser);
        await pepe.mint(user1.address, tokensForUser);
        await testToken.mint(user1.address, tokensForUser);
        
        await doge.mint(user2.address, tokensForUser);
        await pepe.mint(user2.address, tokensForUser);
        await testToken.mint(user2.address, tokensForUser);
        
        // 注意：这里不预授权，因为我们需要在创建交易对后授权给具体的交易对合约
    });
    
    describe("完整交易流程", function () {
        it("创建交易对 -> 添加流动性 -> 进行交易", async function () {
            // 1. 创建Doge-Pepe交易对
            const tx = await factory.createPair(await doge.getAddress(), await pepe.getAddress());
            await tx.wait();
            
            const pairAddress = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
            const pair = await ethers.getContractAt("UniswapV2Pair", pairAddress);
            
            // 2. 添加初始流动性
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            // 检查代币顺序并授权
            const token0Address = await pair.token0();
            const token1Address = await pair.token1();
            const dogeAddress = await doge.getAddress();
            const pepeAddress = await pepe.getAddress();
            
            const isDogeToken0 = token0Address.toLowerCase() === dogeAddress.toLowerCase();
            
            // 根据代币顺序确定参数
            let token0Amount: bigint, token1Amount: bigint;
            
            if (isDogeToken0) {
                // Doge是token0，Pepe是token1
                token0Amount = dogeAmount;
                token1Amount = pepeAmount;
                await doge.approve(pairAddress, dogeAmount);
                await pepe.approve(pairAddress, pepeAmount);
            } else {
                // Pepe是token0，Doge是token1
                token0Amount = pepeAmount;
                token1Amount = dogeAmount;
                await pepe.approve(pairAddress, pepeAmount);
                await doge.approve(pairAddress, dogeAmount);
            }
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            await pair.addLiquidity(token0Amount, token1Amount, deadline);
            
            // 3. 用户1进行交易：Doge -> Pepe
            const dogeIn = ethers.parseUnits("100", 18);
            await doge.connect(user1).approve(pairAddress, dogeIn);
            
            let expectedOut: bigint;
            let user1Before: bigint, user1After: bigint;
            
            if (isDogeToken0) {
                // Doge是token0，Pepe是token1
                expectedOut = await pair.getAmountOut(dogeIn, true);
                user1Before = await pepe.balanceOf(user1.address);
                await pair.connect(user1).swapExactToken0ForToken1(dogeIn, 0, deadline);
                user1After = await pepe.balanceOf(user1.address);
            } else {
                // Pepe是token0，Doge是token1
                expectedOut = await pair.getAmountOut(dogeIn, false);
                user1Before = await pepe.balanceOf(user1.address);
                await pair.connect(user1).swapExactToken1ForToken0(dogeIn, 0, deadline);
                user1After = await pepe.balanceOf(user1.address);
            }
            
            expect(user1After - user1Before).to.equal(expectedOut);
            
            // 4. 用户2进行交易：Pepe -> Doge
            const pepeIn = ethers.parseUnits("200", 18);
            await pepe.connect(user2).approve(pairAddress, pepeIn);
            
            let expectedOut2: bigint;
            let user2Before: bigint, user2After: bigint;
            
            if (isDogeToken0) {
                // Doge是token0，Pepe是token1
                expectedOut2 = await pair.getAmountOut(pepeIn, false);
                user2Before = await doge.balanceOf(user2.address);
                await pair.connect(user2).swapExactToken1ForToken0(pepeIn, 0, deadline);
                user2After = await doge.balanceOf(user2.address);
            } else {
                // Pepe是token0，Doge是token1
                expectedOut2 = await pair.getAmountOut(pepeIn, true);
                user2Before = await doge.balanceOf(user2.address);
                await pair.connect(user2).swapExactToken0ForToken1(pepeIn, 0, deadline);
                user2After = await doge.balanceOf(user2.address);
            }
            
            expect(user2After - user2Before).to.equal(expectedOut2);
            
            // 5. 验证储备量更新
            const [reserve0, reserve1] = await pair.getReserves();
            
            // 验证储备量变化：交易后储备量应该与初始不同，且都大于0
            expect(reserve0).to.not.equal(token0Amount);
            expect(reserve1).to.not.equal(token1Amount);
            expect(reserve0).to.be.gt(0);
            expect(reserve1).to.be.gt(0);
            
            // 验证储备量变化是合理的（不应该为0或负数）
            console.log(`初始储备: token0=${token0Amount}, token1=${token1Amount}`);
            console.log(`最终储备: reserve0=${reserve0}, reserve1=${reserve1}`);
        });
        
        it("多交易对管理", async function () {
            // 创建多个交易对
            await factory.createPair(await doge.getAddress(), await pepe.getAddress());
            await factory.createPair(await doge.getAddress(), await testToken.getAddress());
            await factory.createPair(await pepe.getAddress(), await testToken.getAddress());
            
            // 验证所有交易对都被创建
            expect(await factory.allPairsLength()).to.equal(3);
            
            // 验证每个交易对都存在
            expect(await factory.pairExists(await doge.getAddress(), await pepe.getAddress())).to.be.true;
            expect(await factory.pairExists(await doge.getAddress(), await testToken.getAddress())).to.be.true;
            expect(await factory.pairExists(await pepe.getAddress(), await testToken.getAddress())).to.be.true;
            
            // 获取所有交易对地址
            const pair1 = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
            const pair2 = await factory.getPair(await doge.getAddress(), await testToken.getAddress());
            const pair3 = await factory.getPair(await pepe.getAddress(), await testToken.getAddress());
            
            // 验证地址不同
            expect(pair1).to.not.equal(pair2);
            expect(pair2).to.not.equal(pair3);
            expect(pair1).to.not.equal(pair3);
        });
    });
    
    describe("价格发现机制", function () {
        it("大额交易对价格的影响", async function () {
            // 创建交易对并添加流动性
            await factory.createPair(await doge.getAddress(), await pepe.getAddress());
            const pairAddress = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
            const pair = await ethers.getContractAt("UniswapV2Pair", pairAddress);
            
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            await doge.approve(pairAddress, dogeAmount);
            await pepe.approve(pairAddress, pepeAmount);
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
            
            // 记录初始价格
            const initialPrice = await pair.getPriceToken1PerToken0();
            
            // 进行大额交易
            const largeDogeIn = ethers.parseUnits("500", 18); // 50%的储备量
            await doge.connect(user1).approve(pairAddress, largeDogeIn);
            
            await pair.connect(user1).swapExactToken0ForToken1(largeDogeIn, 0, deadline);
            
            // 记录交易后价格
            const newPrice = await pair.getPriceToken1PerToken0();
            
            // 价格应该发生变化（大额交易导致价格滑点）
            expect(newPrice).to.not.equal(initialPrice);
        });
        
        it("连续小额交易", async function () {
            // 创建交易对并添加流动性
            await factory.createPair(await doge.getAddress(), await pepe.getAddress());
            const pairAddress = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
            const pair = await ethers.getContractAt("UniswapV2Pair", pairAddress);
            
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            await doge.approve(pairAddress, dogeAmount);
            await pepe.approve(pairAddress, pepeAmount);
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
            
            // 进行10次小额交易
            const smallAmount = ethers.parseUnits("10", 18);
            const totalAmount = smallAmount * 10n;
            await doge.connect(user1).approve(pairAddress, totalAmount);
            
            for (let i = 0; i < 10; i++) {
                await pair.connect(user1).swapExactToken0ForToken1(smallAmount, 0, deadline);
            }
            
            // 验证储备量合理更新
            const [reserve0, reserve1] = await pair.getReserves();
            expect(reserve0).to.be.gt(dogeAmount); // Doge储备增加
            expect(reserve1).to.be.lt(pepeAmount); // Pepe储备减少
        });
    });
    
    describe("流动性提供者收益", function () {
        it("流动性提供者获得交易手续费", async function () {
            // 创建交易对
            await factory.createPair(await doge.getAddress(), await pepe.getAddress());
            const pairAddress = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
            const pair = await ethers.getContractAt("UniswapV2Pair", pairAddress);
            
            // 用户1添加流动性
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            await doge.connect(user1).approve(pairAddress, dogeAmount);
            await pepe.connect(user1).approve(pairAddress, pepeAmount);
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            await pair.connect(user1).addLiquidity(dogeAmount, pepeAmount, deadline);
            
            const user1LiquidityBefore = await pair.liquidityOf(user1.address);
            
            // 用户2进行多次交易（产生手续费）
            const tradeAmount = ethers.parseUnits("100", 18);
            const totalTradeAmount = tradeAmount * 5n;
            await doge.connect(user2).approve(pairAddress, totalTradeAmount);
            
            for (let i = 0; i < 5; i++) {
                await pair.connect(user2).swapExactToken0ForToken1(tradeAmount, 0, deadline);
            }
            
            // 用户1移除部分流动性
            const liquidityToRemove = user1LiquidityBefore / 2n;
            const result = await pair.connect(user1).removeLiquidity(liquidityToRemove, deadline);
            const dogeOut = result[0];
            const pepeOut = result[1];
            
            // 验证用户获得了额外的代币（来自手续费）
            const expectedDogeOut = (user1LiquidityBefore / 2n) * (await pair.getReserves())[0] / await pair.totalLiquidity();
            const expectedPepeOut = (user1LiquidityBefore / 2n) * (await pair.getReserves())[1] / await pair.totalLiquidity();
            
            expect(dogeOut).to.be.gt(expectedDogeOut);
            expect(pepeOut).to.be.gt(expectedPepeOut);
        });
    });
    
    describe("边界情况集成测试", function () {
        it("交易对唯一性验证", async function () {
            // 创建交易对
            await factory.createPair(await doge.getAddress(), await pepe.getAddress());
            
            // 尝试以不同顺序创建相同交易对
            await expect(
                factory.createPair(await pepe.getAddress(), await doge.getAddress())
            ).to.be.revertedWith("PAIR_EXISTS");
            
            // 验证查询结果一致
            const pair1 = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
            const pair2 = await factory.getPair(await pepe.getAddress(), await doge.getAddress());
            expect(pair1).to.equal(pair2);
        });
        
        it("极端交易场景", async function () {
            // 创建交易对并添加流动性
            await factory.createPair(await doge.getAddress(), await pepe.getAddress());
            const pairAddress = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
            const pair = await ethers.getContractAt("UniswapV2Pair", pairAddress);
            
            const dogeAmount = ethers.parseUnits("1000", 18);
            const pepeAmount = ethers.parseUnits("2000", 18);
            
            await doge.approve(pairAddress, dogeAmount);
            await pepe.approve(pairAddress, pepeAmount);
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
            
            // 尝试接近储备量的交易（应该成功但有滑点）
            const largeAmount = (dogeAmount * 90n) / 100n; // 90%的储备量
            await doge.connect(user1).approve(pairAddress, largeAmount);
            
            const expectedOut = await pair.getAmountOut(largeAmount, true);
            expect(expectedOut).to.be.gt(0);
            
            await pair.connect(user1).swapExactToken0ForToken1(largeAmount, 0, deadline);
            
            // 验证储备量大幅变化
            const [reserve0, reserve1] = await pair.getReserves();
            expect(reserve0).to.be.gt(dogeAmount);
            expect(reserve1).to.be.lt(pepeAmount);
        });
    });
});
