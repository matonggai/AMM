import {ethers} from "hardhat";
async function main(){
    //1.获取部署者账户
    const [deployer] = await ethers.getSigners();
    console.log("Deploying contracts with account:",deployer.address);
    console.log("Account balance:",(await deployer.provider.getBalance(deployer.address)).toString());

    //2.部署TestToken
    const Token=await ethers.getContractFactory("TestToken");
    const token=await Token.deploy("TestToken","TEST");
    await token.waitForDeployment();
    console.log("TestToken deployed to:",await token.getAddress());

    //3.部署SimpleAMM
    const AMM=await ethers.getContractFactory("SimpleAMM");
    const amm=await AMM.deploy(await token.getAddress())
    await amm.waitForDeployment();
    console.log("SimpleAMM deployed to:",await amm.getAddress());
    // 4. 验证部署
    console.log("Verification:");
    console.log("Token address:", await token.getAddress());
    console.log("AMM address:", await amm.getAddress());
    console.log("AMM token:", await amm.token());
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });