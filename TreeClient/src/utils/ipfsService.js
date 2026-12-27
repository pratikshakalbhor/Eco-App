import axios from 'axios';
import API_URL from "../utils/config.js";

export const uploadToIPFS = async (file) => {
    const url = `${API_URL}/api/media/upload`;
    
    let data = new FormData();
    data.append('file', file);

    try {
        const response = await axios.post(url, data, { withCredentials: true });
        
        return {
            hash: response.data.ipfs_hash,
            url: response.data.url
        };
    } catch (error) {
        console.error("Error uploading to IPFS via Backend:", error);
        throw error;
    }
};
