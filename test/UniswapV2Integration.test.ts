import { expect } from "chai";
import { timeStamp } from "console";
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
            
            // 检查代币顺序并正确授权
            const token0Address = await pair.token0();
            const dogeAddress = await doge.getAddress();
            const isDogeToken0 = dogeAddress.toLowerCase() === token0Address.toLowerCase();
            
            if (isDogeToken0) {
                await doge.approve(pairAddress, dogeAmount);
                await pepe.approve(pairAddress, pepeAmount);
            } else {
                await pepe.approve(pairAddress, pepeAmount);
                await doge.approve(pairAddress, dogeAmount);
            }
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            if (isDogeToken0) {
                await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
            } else {
                await pair.addLiquidity(pepeAmount, dogeAmount, deadline);
            }
            
            // 记录初始价格
            const initialPrice = await pair.getPriceToken1PerToken0();
            
            // 进行大额交易
            const largeDogeIn = ethers.parseUnits("500", 18); // 50%的储备量
            await doge.connect(user1).approve(pairAddress, largeDogeIn);

            //执行swap:用100doge换pepe
            // 判断 DOGE 是 token0 还是 token1
            const dogeAddress = await doge.getAddress();
            const token0Address = await pair.token0();

            if (dogeAddress.toLowerCase() === token0Address.toLowerCase()) {
                // DOGE 是 token0，用 DOGE 换 PEPE
                await pair.connect(user1).swapExactToken0ForToken1(largeDogeIn,0,deadline);
            } else {
                // DOGE 是 token1，用 DOGE 换 PEPE
                await pair.connect(user1).swapExactToken1ForToken0(largeDogeIn,0,deadline);
            }
            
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
            
            // 检查代币顺序并正确授权
            const token0Address = await pair.token0();
            const dogeAddress = await doge.getAddress();
            const isDogeToken0 = dogeAddress.toLowerCase() === token0Address.toLowerCase();
            
            if (isDogeToken0) {
                await doge.approve(pairAddress, dogeAmount);
                await pepe.approve(pairAddress, pepeAmount);
            } else {
                await pepe.approve(pairAddress, pepeAmount);
                await doge.approve(pairAddress, dogeAmount);
            }
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            if (isDogeToken0) {
                await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
            } else {
                await pair.addLiquidity(pepeAmount, dogeAmount, deadline);
            }
            
            // 进行10次小额交易
            const smallAmount = ethers.parseUnits("10", 18);
            const totalAmount = smallAmount * 10n;
            await doge.connect(user1).approve(pairAddress, totalAmount);
            
            // 判断 DOGE 是 token0 还是 token1
            const dogeAddress = await doge.getAddress();
            const token0Address = await pair.token0();
            const isDogeToken0 = dogeAddress.toLowerCase() === token0Address.toLowerCase();
            
            for (let i = 0; i < 10; i++) {
                if (isDogeToken0) {
                    await pair.connect(user1).swapExactToken0ForToken1(smallAmount, 0, deadline);
                } else {
                    await pair.connect(user1).swapExactToken1ForToken0(smallAmount, 0, deadline);
                }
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
            
            // 检查代币顺序并正确授权
            const token0Address = await pair.token0();
            const dogeAddress = await doge.getAddress();
            const isDogeToken0 = dogeAddress.toLowerCase() === token0Address.toLowerCase();
            
            if (isDogeToken0) {
                await doge.connect(user1).approve(pairAddress, dogeAmount);
                await pepe.connect(user1).approve(pairAddress, pepeAmount);
            } else {
                await pepe.connect(user1).approve(pairAddress, pepeAmount);
                await doge.connect(user1).approve(pairAddress, dogeAmount);
            }
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            if (isDogeToken0) {
                await pair.connect(user1).addLiquidity(dogeAmount, pepeAmount, deadline);
            } else {
                await pair.connect(user1).addLiquidity(pepeAmount, dogeAmount, deadline);
            }
            
            const user1LiquidityBefore = await pair.liquidityOf(user1.address);
            
            // 用户2进行多次交易（产生手续费）
            const tradeAmount = ethers.parseUnits("100", 18);
            const totalTradeAmount = tradeAmount * 5n;
            await doge.connect(user2).approve(pairAddress, totalTradeAmount);
            
            // 判断 DOGE 是 token0 还是 token1
            const dogeAddress = await doge.getAddress();
            const token0Address = await pair.token0();
            const isDogeToken0 = dogeAddress.toLowerCase() === token0Address.toLowerCase();
            
            for (let i = 0; i < 5; i++) {
                if (isDogeToken0) {
                    await pair.connect(user2).swapExactToken0ForToken1(tradeAmount, 0, deadline);
                } else {
                    await pair.connect(user2).swapExactToken1ForToken0(tradeAmount, 0, deadline);
                }
            }
            
            // 用户1移除部分流动性
            const liquidityToRemove = user1LiquidityBefore / 2n;
            const result = await pair.connect(user1).removeLiquidity(liquidityToRemove, deadline);
            const dogeOut = result[0];
            const pepeOut = result[1];
            
            // 验证用户获得了额外的代币（来自手续费）
            const reserves = await pair.getReserves();
            const totalLiquidity = await pair.totalLiquidity();
            const expectedDogeOut = (user1LiquidityBefore / 2n) * reserves[0] / totalLiquidity;
            const expectedPepeOut = (user1LiquidityBefore / 2n) * reserves[1] / totalLiquidity;
            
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
            
            // 检查代币顺序并正确授权
            const token0Address = await pair.token0();
            const dogeAddress = await doge.getAddress();
            const isDogeToken0 = dogeAddress.toLowerCase() === token0Address.toLowerCase();
            
            if (isDogeToken0) {
                await doge.approve(pairAddress, dogeAmount);
                await pepe.approve(pairAddress, pepeAmount);
            } else {
                await pepe.approve(pairAddress, pepeAmount);
                await doge.approve(pairAddress, dogeAmount);
            }
            
            const latest = await ethers.provider.getBlock("latest");
            const deadline = BigInt(latest!.timestamp) + 3600n;
            
            if (isDogeToken0) {
                await pair.addLiquidity(dogeAmount, pepeAmount, deadline);
            } else {
                await pair.addLiquidity(pepeAmount, dogeAmount, deadline);
            }
            
            // 尝试接近储备量的交易（应该成功但有滑点）
            const largeAmount = (dogeAmount * 90n) / 100n; // 90%的储备量
            await doge.connect(user1).approve(pairAddress, largeAmount);
            
            // 判断 DOGE 是 token0 还是 token1
            const dogeAddress = await doge.getAddress();
            const token0Address = await pair.token0();
            const isDogeToken0 = dogeAddress.toLowerCase() === token0Address.toLowerCase();
            
            const expectedOut = await pair.getAmountOut(largeAmount, isDogeToken0);
            expect(expectedOut).to.be.gt(0);
            
            if (isDogeToken0) {
                await pair.connect(user1).swapExactToken0ForToken1(largeAmount, 0, deadline);
            } else {
                await pair.connect(user1).swapExactToken1ForToken0(largeAmount, 0, deadline);
            }
            
            // 验证储备量大幅变化
            const [reserve0, reserve1] = await pair.getReserves();
            expect(reserve0).to.be.gt(dogeAmount);
            expect(reserve1).to.be.lt(pepeAmount);
        });
    });
    
    describe("TWAP 时间加权平均价格测试", function () {
        let pair: any;
        
        beforeEach(async function () {
            // 创建交易对
            await factory.createPair(await doge.getAddress(), await pepe.getAddress());
            const pairAddress = await factory.getPair(await doge.getAddress(), await pepe.getAddress());
            pair = await ethers.getContractAt("UniswapV2Pair", pairAddress);
            
            // 添加初始流动性
            const liquidityAmount = ethers.parseUnits("1000", 18);
            await doge.approve(pairAddress, liquidityAmount);
            await pepe.approve(pairAddress, liquidityAmount);
            
            // 获取当前时间戳并设置未来的deadline
            const currentBlock = await ethers.provider.getBlock('latest');
            const futureDeadline = currentBlock.timestamp + 3600;
            
            await pair.addLiquidity(liquidityAmount, liquidityAmount, futureDeadline);
        });
        
        it("基础累计功能：时间推进时价格累计", async function () {
            // 1. 记录初始状态
            const initialReserves = await pair.getReserves();
            const initialPrice0Cumulative = await pair.price0CumulativeLast();
            const initialPrice1Cumulative = await pair.price1CumulativeLast();
            const initialTimestamp = await pair.blockTimestampLast();
            
            console.log("初始储备:", initialReserves);
            console.log("初始累计价格:", { initialPrice0Cumulative, initialPrice1Cumulative });
            console.log("初始时间戳:", initialTimestamp);
            
            // 2. 计算预期价格（UQ112x112格式）
            const reserve0 = initialReserves[0];
            const reserve1 = initialReserves[1];
            const expectedPrice0UQ = (reserve1 << 112n) / reserve0;
            const expectedPrice1UQ = (reserve0 << 112n) / reserve1;
            
            console.log("预期价格0 (UQ112x112):", expectedPrice0UQ.toString());
            console.log("预期价格1 (UQ112x112):", expectedPrice1UQ.toString());
            
            // 3. 推进时间（1小时 = 3600秒）
            const timeAdvance = 3600;
            await ethers.provider.send("evm_increaseTime", [timeAdvance]);
            await ethers.provider.send("evm_mine", []); // 挖一个新区块
            
            // 4. 触发更新（通过添加少量流动性）
            const smallAmount = ethers.parseUnits("1", 18);
            await doge.approve(await pair.getAddress(), smallAmount);
            await pepe.approve(await pair.getAddress(), smallAmount);
            
            // 获取当前时间戳并设置未来的deadline
            const currentBlock = await ethers.provider.getBlock('latest');
            const futureDeadline = currentBlock.timestamp + 3600;
            
            await pair.addLiquidity(smallAmount, smallAmount, futureDeadline);
            
            // 5. 检查累计价格
            const finalPrice0Cumulative = await pair.price0CumulativeLast();
            const finalPrice1Cumulative = await pair.price1CumulativeLast();
            const finalTimestamp = await pair.blockTimestampLast();
            
            console.log("最终累计价格:", { finalPrice0Cumulative, finalPrice1Cumulative });
            console.log("最终时间戳:", finalTimestamp);
            
            // 6. 验证累计是否正确
            const expectedCumulative0 = initialPrice0Cumulative + expectedPrice0UQ * BigInt(timeAdvance);
            const expectedCumulative1 = initialPrice1Cumulative + expectedPrice1UQ * BigInt(timeAdvance);
            
            console.log("预期累计价格0:", expectedCumulative0.toString());
            console.log("预期累计价格1:", expectedCumulative1.toString());
            
            // 允许小的精度误差（由于整数除法）
            const tolerance = BigInt(100000000000000000000000000000000000); // 允许更大的误差
            
            expect(finalPrice0Cumulative).to.be.closeTo(expectedCumulative0, tolerance);
            expect(finalPrice1Cumulative).to.be.closeTo(expectedCumulative1, tolerance);
            
            // 7. 验证时间戳更新
            expect(finalTimestamp).to.be.greaterThan(initialTimestamp);
            
            console.log("✅ 基础累计功能测试通过");
        });
        
        it("currentCumulativePrices 函数测试", async function () {
            // 1. 推进时间
            const timeAdvance = 1800; // 30分钟
            await ethers.provider.send("evm_increaseTime", [timeAdvance]);
            await ethers.provider.send("evm_mine", []);
            
            // 2. 调用 currentCumulativePrices
            const [price0Cumulative, price1Cumulative, currentTimestamp] = await pair.currentCumulativePrices();
            
            console.log("当前累计价格:", { price0Cumulative, price1Cumulative });
            console.log("当前时间戳:", currentTimestamp);
            
            // 3. 验证返回的时间戳是当前时间
            const blockTimestamp = await ethers.provider.getBlock('latest');
            expect(currentTimestamp).to.equal(blockTimestamp.timestamp);
            
            // 4. 验证累计价格包含了时间推进的累计
            const reserves = await pair.getReserves();
            const reserve0 = reserves[0];
            const reserve1 = reserves[1];
            
            const expectedPrice0UQ = (reserve1 << 112n) / reserve0;
            const expectedPrice1UQ = (reserve0 << 112n) / reserve1;
            
            // 获取上次累计值
            const lastPrice0Cumulative = await pair.price0CumulativeLast();
            const lastPrice1Cumulative = await pair.price1CumulativeLast();
            const lastTimestamp = await pair.blockTimestampLast();
            
            const elapsed = currentTimestamp - lastTimestamp;
            const expectedCumulative0 = lastPrice0Cumulative + expectedPrice0UQ * BigInt(elapsed);
            const expectedCumulative1 = lastPrice1Cumulative + expectedPrice1UQ * BigInt(elapsed);
            
            console.log("预期累计价格0:", expectedCumulative0.toString());
            console.log("预期累计价格1:", expectedCumulative1.toString());
            
            const tolerance = BigInt(1000);
            expect(price0Cumulative).to.be.closeTo(expectedCumulative0, tolerance);
            expect(price1Cumulative).to.be.closeTo(expectedCumulative1, tolerance);
            
            console.log("✅ currentCumulativePrices 函数测试通过");
        });
        it("价格变化对TWAP的影响：验证交易后TWAP计算",async function(){
            //记录初始观测点
            const [initialPrice0Cum,initialPrice1Cum,initialTimestamp]=await pair.currentCumulativePrices();
            const initialReserves = await pair.getReserves();

            console.log("初始观测点：",{
                price0Cum:initialPrice0Cum.toString(),
                price1Cum:initialPrice1Cum.toString(),
                timestamp:initialTimestamp,
                reserves:initialReserves
            });
            //推进时间
            const timeAdvance1 = 1800;
            await ethers.provider.send("evm_increaseTime",[timeAdvance1]);
            await ethers.provider.send("evm_mine",[]);

            //执行大额交易改变价格
            const swapAmount = ethers.parseUnits("100",18);
            await doge.approve(await pair.getAddress(),swapAmount);

            const currentBlock = await ethers.provider.getBlock('latest');
            const futureDeadline = currentBlock.timestamp + 3600;

            //执行swap:用100doge换pepe
            // 判断 DOGE 是 token0 还是 token1
            const dogeAddress = await doge.getAddress();
            const token0Address = await pair.token0();
            if (dogeAddress.toLowerCase() === token0Address.toLowerCase()) {
                // DOGE 是 token0，用 DOGE 换 PEPE
                await pair.swapExactToken0ForToken1(swapAmount, 0, futureDeadline);
                console.log("执行 swapExactToken0ForToken1");
            } else {
                // DOGE 是 token1，用 DOGE 换 PEPE
                await pair.swapExactToken1ForToken0(swapAmount, 0, futureDeadline);
                console.log("执行 swapExactToken1ForToken0");
            }

            //记录交易后的状态
            const afterSwapReserves=await pair.getReserves();
            const [afterSwapPrice0Cum,afterSwapPrice1Cum,afterSwapTimestamp]=await pair.currentCumulativePrices();

            console.log("交易后状态：",{
                reserves:afterSwapReserves,
                price0Cum:afterSwapPrice0Cum,
                price1Cum:afterSwapPrice1Cum,
                timeStamp:afterSwapTimestamp
            });
            
            //在推进时间
            const timeAdvance2 = 1800;
            await ethers.provider.send("evm_increaseTime",[timeAdvance2]);
            await ethers.provider.send("evm_mine",[]);

            //记录最终观测点
            const [finalPrice0Cum, finalPrice1Cum, finalTimestamp] = await pair.currentCumulativePrices();
    
            console.log("最终观测点:", {
                price0Cum: finalPrice0Cum.toString(),
                price1Cum: finalPrice1Cum.toString(),
                timestamp: finalTimestamp
            });

            //计算TWAP
            const totalTime=finalTimestamp-initialTimestamp;
            const price0CumulativeDiff = finalPrice0Cum-initialPrice0Cum;
            const price1CumulativeDiff = finalPrice1Cum-initialPrice1Cum;

            const twap0UQ = price0CumulativeDiff / BigInt(totalTime);
            const twap1UQ = price1CumulativeDiff / BigInt(totalTime);

            // 转换为人类可读的价格
            const twap0Readable = Number(twap0UQ) / (2 ** 112);
            const twap1Readable = Number(twap1UQ) / (2 ** 112);
            
            console.log("TWAP 计算结果:", {
                totalTime: totalTime.toString(),
                twap0UQ: twap0UQ.toString(),
                twap1UQ: twap1UQ.toString(),
                twap0Readable: twap0Readable,
                twap1Readable: twap1Readable
            });
            
            // 8. 计算瞬时价格对比
            const finalReserves = await pair.getReserves();
            const instantPrice0 = Number(finalReserves[1]) / Number(finalReserves[0]);
            const instantPrice1 = Number(finalReserves[0]) / Number(finalReserves[1]);
            
            console.log("瞬时价格对比:", {
                instantPrice0: instantPrice0,
                instantPrice1: instantPrice1,
                twap0Readable: twap0Readable,
                twap1Readable: twap1Readable
            });

            // 9. 验证 TWAP 反映了价格变化的时间加权平均
            // TWAP 应该介于初始价格和最终价格之间
            const initialPrice0 = Number(initialReserves[1]) / Number(initialReserves[0]);
            const initialPrice1 = Number(initialReserves[0]) / Number(initialReserves[1]);
            
            console.log("价格变化分析:", {
                initialPrice0: initialPrice0,
                finalPrice0: instantPrice0,
                twap0: twap0Readable,
                initialPrice1: initialPrice1,
                finalPrice1: instantPrice1,
                twap1: twap1Readable
            });
            
            // 验证 TWAP 在初始价格和最终价格之间
            expect(twap0Readable).to.be.greaterThan(Math.min(initialPrice0, instantPrice0));
            expect(twap0Readable).to.be.lessThan(Math.max(initialPrice0, instantPrice0));
            
            expect(twap1Readable).to.be.greaterThan(Math.min(initialPrice1, instantPrice1));
            expect(twap1Readable).to.be.lessThan(Math.max(initialPrice1, instantPrice1));
            
            console.log("✅ 价格变化对 TWAP 影响测试通过");
        })
    });
});
