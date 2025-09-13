import type { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import "dotenv/config"; // 添加这行
const config: HardhatUserConfig = {
  solidity: "0.8.28",
  networks:{
    hardhat:{
      chainId:31337,
    },
    sepolia:{
      url:process.env.SEPOLIA_RPC_URL||"",
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
      chainId: 11155111,
    }
  },
  etherscan:{
    apiKey:{
      sepolia:process.env.ETHERSCAN_API_KEY||"",
    }
  }
};

export default config;
