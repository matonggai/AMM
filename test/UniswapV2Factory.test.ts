import { expect } from "chai";
import { ethers } from "hardhat";

describe("UniswapV2Factory", function () {
    let factory: any;
    let deployer: any, user: any;
    
    beforeEach(async function () {
        [deployer, user] = await ethers.getSigners();
        const Factory = await ethers.getContractFactory("UniswapV2Factory");
        factory = await Factory.deploy();
        await factory.waitForDeployment();
    });
    it("基础功能测试 - 创建交易对", async function () {
        const Token0 = await ethers.getContractFactory("Doge");
        const Token1 = await ethers.getContractFactory("Pepe");
        const token0 = await Token0.deploy("Doge","DOGE");
        const token1 = await Token1.deploy("Pepe","PEPE");
        await token0.waitForDeployment();
        await token1.waitForDeployment();

        const tx = await factory.createPair(await token0.getAddress(), await token1.getAddress());
        const receipt = await tx.wait();
        const pairAddress = await factory.getPair(await token0.getAddress(), await token1.getAddress());

        // 测试getPair映射
        expect(await factory.getPair(await token0.getAddress(), await token1.getAddress())).to.equal(pairAddress);
        expect(await factory.getPair(await token1.getAddress(), await token0.getAddress())).to.equal(pairAddress);
        
        // 测试allPairs数组
        expect(await factory.allPairsLength()).to.equal(1);
        expect(await factory.allPairs(0)).to.equal(pairAddress);
        
        // 测试pairExists函数
        expect(await factory.pairExists(await token0.getAddress(), await token1.getAddress())).to.be.true;
        expect(await factory.pairExists(await token1.getAddress(), await token0.getAddress())).to.be.true;
    });
    it("边界测试 - 错误情况", async function () {
        const Token0 = await ethers.getContractFactory("Doge");
        const Token1 = await ethers.getContractFactory("Pepe");
        const token0 = await Token0.deploy("Doge","DOGE");
        const token1 = await Token1.deploy("Pepe","PEPE");
        await token0.waitForDeployment();
        await token1.waitForDeployment();
        
        // 测试相同地址
        await expect(
            factory.createPair(await token0.getAddress(), await token0.getAddress())
        ).to.be.revertedWith("IDENTICAL_ADDRESSES");
        
        // 测试零地址
        await expect(
            factory.createPair(ethers.ZeroAddress, await token1.getAddress())
        ).to.be.revertedWith("ZERO_ADDRESS");
        
        // 先创建一个交易对
        await factory.createPair(await token0.getAddress(), await token1.getAddress());
        
        // 测试重复创建
        await expect(
            factory.createPair(await token0.getAddress(), await token1.getAddress())
        ).to.be.revertedWith("PAIR_EXISTS");
        
        // 测试反向重复创建
        await expect(
            factory.createPair(await token1.getAddress(), await token0.getAddress())
        ).to.be.revertedWith("PAIR_EXISTS");
    });
    it("事件测试 - PairCreated事件", async function(){
        const Token0 = await ethers.getContractFactory("Doge");
        const Token1 = await ethers.getContractFactory("Pepe");
        const token0 = await Token0.deploy("Doge","DOGE");
        const token1 = await Token1.deploy("Pepe","PEPE");
        await token0.waitForDeployment();
        await token1.waitForDeployment();
        
        const token0Address = await token0.getAddress();
        const token1Address = await token1.getAddress();
        
        const tx = await factory.createPair(token0Address, token1Address);
        const receipt = await tx.wait();
        const pairAddress = await factory.getPair(token0Address, token1Address);
        
        await expect(tx)
            .to.emit(factory, "PairCreated")
            .withArgs(token0Address, token1Address, pairAddress, 1);
    });
    
    it("多交易对测试", async function () {
        const Doge = await ethers.getContractFactory("Doge");
        const Pepe = await ethers.getContractFactory("Pepe");
        const TestToken = await ethers.getContractFactory("TestToken");
        
        const doge = await Doge.deploy("Doge","DOGE");
        const pepe = await Pepe.deploy("Pepe","PEPE");
        const testToken = await TestToken.deploy("TestToken","TEST");
        
        await doge.waitForDeployment();
        await pepe.waitForDeployment();
        await testToken.waitForDeployment();
        
        // 创建多个交易对
        await factory.createPair(await doge.getAddress(), await pepe.getAddress());
        await factory.createPair(await doge.getAddress(), await testToken.getAddress());
        await factory.createPair(await pepe.getAddress(), await testToken.getAddress());
        
        // 验证所有交易对都被正确记录
        expect(await factory.allPairsLength()).to.equal(3);
        
        // 验证每个交易对都存在
        expect(await factory.pairExists(await doge.getAddress(), await pepe.getAddress())).to.be.true;
        expect(await factory.pairExists(await doge.getAddress(), await testToken.getAddress())).to.be.true;
        expect(await factory.pairExists(await pepe.getAddress(), await testToken.getAddress())).to.be.true;
    });
});
